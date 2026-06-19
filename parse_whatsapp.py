#!/usr/bin/env python3
"""
parse_whatsapp.py — Parse a WhatsApp exported chat (.txt file) into chunks.

WhatsApp exports look like:
  [23/05/2024, 09:14:32] Ceez: Let's discuss the Q2 targets today
  [23/05/2024, 09:15:01] Evans: Agreed, I'll pull the numbers

This parser groups messages into conversational windows (not individual lines)
so context is preserved across a back-and-forth exchange.

Usage:
  python ingestion/parse_whatsapp.py --file chat.txt --name "Strategy Chat May 2024"
"""

import re
import sys
import json
import argparse
from datetime import datetime


WHATSAPP_LINE = re.compile(
    r'^\[?(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AP]M)?)\]?\s+-?\s+(.+?):\s+(.+)$'
)


def parse_whatsapp(path: str) -> list[dict]:
    """Parse WhatsApp .txt export into list of {sender, timestamp, message}."""
    messages = []
    current_sender = None
    current_time = None
    current_lines = []

    with open(path, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue

            match = WHATSAPP_LINE.match(line)
            if match:
                # Save previous message
                if current_lines:
                    messages.append({
                        "sender": current_sender,
                        "timestamp": current_time,
                        "message": " ".join(current_lines)
                    })
                date_str, time_str, sender, message = match.groups()
                current_sender = sender.strip()
                current_time = f"{date_str} {time_str}"
                current_lines = [message.strip()]
            else:
                # Continuation of previous message (line break in WhatsApp)
                if current_lines is not None:
                    current_lines.append(line)

    # Save last message
    if current_lines:
        messages.append({
            "sender": current_sender,
            "timestamp": current_time,
            "message": " ".join(current_lines)
        })

    return messages


def chunk_messages(messages: list[dict], window: int = 20) -> list[str]:
    """
    Group messages into sliding windows of `window` messages each.
    Preserves conversational context across turns.
    PII note: sender names are included — access control handles visibility.
    """
    chunks = []
    for i in range(0, len(messages), window // 2):  # 50% overlap
        window_msgs = messages[i:i + window]
        if not window_msgs:
            break
        chunk_lines = []
        for m in window_msgs:
            chunk_lines.append(f"[{m['timestamp']}] {m['sender']}: {m['message']}")
        chunks.append("\n".join(chunk_lines))
    return chunks


def process_whatsapp(path: str, name: str) -> list[dict]:
    sys.stderr.write(f"[parse_whatsapp] Parsing: {path}\n")
    messages = parse_whatsapp(path)
    sys.stderr.write(f"[parse_whatsapp] Found {len(messages)} messages\n")
    chunks = chunk_messages(messages)
    sys.stderr.write(f"[parse_whatsapp] Created {len(chunks)} chunks\n")

    return [
        {
            "content": chunk,
            "document_name": name,
            "source_type": "whatsapp",
            "chunk_index": i,
        }
        for i, chunk in enumerate(chunks)
    ]


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--file", required=True)
    parser.add_argument("--name", required=True)
    args = parser.parse_args()

    chunks = process_whatsapp(args.file, args.name)
    print(json.dumps(chunks))
