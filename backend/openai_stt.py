"""
openai_stt.py — OpenAI Whisper Speech-to-Text + GPT Speaker Diarization

Workflow:
  1. Accumulate raw PCM audio chunks in memory during a WebSocket session.
  2. On session end, convert PCM → WAV in memory and send to Whisper API.
  3. Pass the raw transcript to GPT-4o-mini to produce a diarized JSON
     with [Doctor] / [Patient] speaker labels.
  4. Return both the raw transcript text and the structured diarized JSON.
"""

from __future__ import annotations

import io
import json
import os
import struct
import wave
from typing import Any

import httpx

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
WHISPER_API_URL = "https://api.openai.com/v1/audio/transcriptions"
CHAT_API_URL = "https://api.openai.com/v1/chat/completions"

# Audio parameters that the frontend streams (must match what useGnaniVoice sends)
SAMPLE_RATE = 16_000      # 16 kHz
CHANNELS = 1              # mono
SAMPLE_WIDTH = 2          # 16-bit PCM  → 2 bytes per sample

# Minimum audio length (in bytes) to bother sending to Whisper.
# 16 kHz × 1 ch × 2 bytes × 0.5 s = 16 000 bytes
MIN_AUDIO_BYTES = 16_000

# Diarization prompt fed to GPT
DIARIZATION_SYSTEM_PROMPT = """\
You are an expert clinical conversation diarization specialist.
You receive the raw, single-stream transcript of a doctor–patient consultation recorded in one audio stream.
Your job is to reconstruct the natural, chronological back-and-forth dialogue between the Doctor and the Patient.
Return ONLY valid JSON with a "dialogue" key containing the array of turns — no markdown, no extra text.

Strict Rules:
1. Maintain chronological conversational order (Doctor asks -> Patient answers -> Doctor responds/examines -> Patient replies).
2. NEVER cluster or group all Doctor statements into one single block and all Patient statements into another block. The conversation must alternate naturally.
3. Assign each spoken utterance to either "Doctor" or "Patient":
   - Doctor: Greetings, clinical questions, examination requests, diagnostic advice, prescriptions, follow-up instructions.
   - Patient: Descriptions of pain/symptoms, answers to doctor's questions ("Yes sir", "No sir", duration of pain, etc.).
4. Preserve the exact verbatim words from the transcript without altering, omitting, or hallucinating words.

Output format:
{
  "dialogue": [
    {"speaker": "Doctor", "text": "Hello, Chinmay, what problem do you have?"},
    {"speaker": "Patient", "text": "Sir, I have a stomach ache since morning."},
    {"speaker": "Doctor", "text": "Have you taken any medicine, Chinmay?"},
    {"speaker": "Patient", "text": "No, Sir."},
    {"speaker": "Doctor", "text": "And how many days since you have been having this pain?"},
    {"speaker": "Patient", "text": "Sir, I have been having this pain since two days."},
    {"speaker": "Doctor", "text": "Okay, Chinmay, if you still feel pain after five days, come again."}
  ]
}
"""


# ---------------------------------------------------------------------------
# PCM → WAV helper
# ---------------------------------------------------------------------------

def pcm_to_wav(pcm_bytes: bytes) -> bytes:
    """
    Wraps raw 16-bit little-endian PCM bytes in a WAV container
    so OpenAI Whisper can accept it.
    Returns the WAV file as bytes.
    """
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(CHANNELS)
        wf.setsampwidth(SAMPLE_WIDTH)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm_bytes)
    buf.seek(0)
    return buf.read()


# ---------------------------------------------------------------------------
# Whisper transcription
# ---------------------------------------------------------------------------

async def transcribe_audio(pcm_bytes: bytes, language: str = "en") -> str:
    """
    Send accumulated PCM audio to OpenAI Whisper-1 and return the raw transcript string.

    Args:
        pcm_bytes: Raw 16-bit LE PCM audio bytes.
        language:  BCP-47 language code hint (e.g. "en", "hi", "mr").

    Returns:
        Plain text transcript string (may be empty if audio was silent).

    Raises:
        RuntimeError: on API errors.
    """
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not set in backend/.env")

    if len(pcm_bytes) < MIN_AUDIO_BYTES:
        return ""

    wav_bytes = pcm_to_wav(pcm_bytes)

    # Strip region suffix for Whisper (hi-IN → hi, mr-IN → mr, en-IN → en)
    lang_hint = language.split("-")[0].lower()

    async with httpx.AsyncClient(timeout=60.0) as client:
        response = await client.post(
            WHISPER_API_URL,
            headers={"Authorization": f"Bearer {api_key}"},
            files={"file": ("audio.wav", wav_bytes, "audio/wav")},
            data={
                "model": "whisper-1",
                "language": lang_hint,
                "response_format": "text",
            },
        )

    if response.status_code != 200:
        raise RuntimeError(
            f"Whisper API error {response.status_code}: {response.text[:300]}"
        )

    return response.text.strip()


# ---------------------------------------------------------------------------
# GPT-based speaker diarization
# ---------------------------------------------------------------------------

async def diarize_transcript(raw_transcript: str) -> list[dict[str, str]]:
    """
    Use GPT-4o-mini to split a raw transcript into Doctor / Patient turns.

    Args:
        raw_transcript: Plain text from Whisper.

    Returns:
        List of dicts: [{"speaker": "Doctor"|"Patient", "text": "..."}]
        Falls back to a single-turn Doctor entry if GPT call fails.
    """
    if not raw_transcript.strip():
        return []

    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        return [{"speaker": "Doctor", "text": raw_transcript}]

    model = os.getenv("OPENAI_MODEL", "gpt-4o-mini")

    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": DIARIZATION_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": (
                    "Diarize the following teleconsultation transcript:\n\n"
                    + raw_transcript
                ),
            },
        ],
        "temperature": 0.0,
        "response_format": {"type": "json_object"},
    }

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            res = await client.post(
                CHAT_API_URL,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )

        if res.status_code != 200:
            print(f"[Diarize] GPT error {res.status_code}: {res.text[:200]}")
            return [{"speaker": "Doctor", "text": raw_transcript}]

        content = res.json()["choices"][0]["message"]["content"]

        # GPT returns a JSON object — the turns array may be under any key
        parsed = json.loads(content)
        if isinstance(parsed, list):
            turns = parsed
        else:
            # Find the first list value in the response object
            turns = next(
                (v for v in parsed.values() if isinstance(v, list)),
                [{"speaker": "Doctor", "text": raw_transcript}],
            )

        # Validate and normalise each turn
        clean_turns: list[dict[str, str]] = []
        for turn in turns:
            speaker = str(turn.get("speaker", "Doctor")).strip()
            text = str(turn.get("text", "")).strip()
            if not text:
                continue
            # Normalise speaker to exactly "Doctor" or "Patient"
            if speaker.lower() not in {"doctor", "patient"}:
                speaker = "Doctor"
            else:
                speaker = speaker.capitalize()
            clean_turns.append({"speaker": speaker, "text": text})

        return clean_turns if clean_turns else [{"speaker": "Doctor", "text": raw_transcript}]

    except Exception as e:
        print(f"[Diarize] Error calling GPT diarization: {e}")
        return [{"speaker": "Doctor", "text": raw_transcript}]


# ---------------------------------------------------------------------------
# Combined pipeline — called from the WebSocket handler
# ---------------------------------------------------------------------------

async def transcribe_and_diarize(
    pcm_bytes: bytes,
    language: str = "en-IN",
) -> dict[str, Any]:
    """
    Full pipeline: PCM → Whisper → GPT diarization → structured output.

    Args:
        pcm_bytes: Raw accumulated PCM audio for the session.
        language:  BCP-47 language hint from the frontend (e.g. "en-IN").

    Returns:
        {
            "raw_transcript": "...",          # plain text from Whisper
            "diarized": [                     # speaker-attributed turns
                {"speaker": "Doctor",  "text": "..."},
                {"speaker": "Patient", "text": "..."},
                ...
            ],
            "formatted_transcript": "...",    # [Doctor]: ...\n[Patient]: ...\n...
        }
    """
    raw = await transcribe_audio(pcm_bytes, language=language)

    if not raw:
        return {
            "raw_transcript": "",
            "diarized": [],
            "formatted_transcript": "",
        }

    turns = await diarize_transcript(raw)

    formatted = "\n".join(
        f"[{t['speaker']}]: {t['text']}" for t in turns
    )

    return {
        "raw_transcript": raw,
        "diarized": turns,
        "formatted_transcript": formatted,
    }
