#!/usr/bin/env python3
"""
parse_pdf.py — Extract and chunk text from a PDF file.

Usage:
  python ingestion/parse_pdf.py --file path/to/doc.pdf --name "Meeting Notes June"

Outputs JSON array of chunks to stdout, which embed.js reads and stores.
"""

import sys
import json
import argparse

def extract_text(path: str) -> str:
    """Extract text from PDF. Falls back to OCR if no text layer found."""
    import pdfplumber

    full_text = ""
    with pdfplumber.open(path) as pdf:
        for i, page in enumerate(pdf.pages):
            text = page.extract_text()
            if text and text.strip():
                full_text += f"\n--- Page {i+1} ---\n{text}"

    if not full_text.strip():
        # No text layer found — PDF is likely scanned
        # OCR fallback (requires: pip install pytesseract pdf2image)
        try:
            import pytesseract
            from pdf2image import convert_from_path
            sys.stderr.write(f"[parse_pdf] No text layer found in {path}, running OCR...\n")
            images = convert_from_path(path, dpi=150)
            for i, img in enumerate(images):
                text = pytesseract.image_to_string(img)
                if text.strip():
                    full_text += f"\n--- Page {i+1} (OCR) ---\n{text}"
        except ImportError:
            sys.stderr.write("[parse_pdf] OCR libraries not installed. Run: pip install pytesseract pdf2image\n")

    return full_text


def chunk_text(text: str, chunk_size: int = 500, overlap: int = 50) -> list[str]:
    """
    Split text into overlapping word-level chunks.
    500 words per chunk, 50-word overlap to avoid losing context at boundaries.
    """
    words = text.split()
    if not words:
        return []

    chunks = []
    i = 0
    while i < len(words):
        chunk_words = words[i:i + chunk_size]
        chunk = " ".join(chunk_words)
        if chunk.strip():
            chunks.append(chunk)
        i += chunk_size - overlap

    return chunks


def process_pdf(path: str, name: str) -> list[dict]:
    """
    Full pipeline: PDF → text → chunks → tagged dicts ready for embedding.
    Each dict includes the source doc name for citation in answers.
    """
    sys.stderr.write(f"[parse_pdf] Extracting text from: {path}\n")
    text = extract_text(path)

    if not text.strip():
        sys.stderr.write(f"[parse_pdf] WARNING: No text extracted from {path}\n")
        return []

    sys.stderr.write(f"[parse_pdf] Extracted {len(text.split())} words\n")
    chunks = chunk_text(text)
    sys.stderr.write(f"[parse_pdf] Created {len(chunks)} chunks\n")

    return [
        {
            "content": chunk,
            "document_name": name,
            "source_type": "pdf",
            "chunk_index": i,
        }
        for i, chunk in enumerate(chunks)
    ]


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--file", required=True, help="Path to PDF file")
    parser.add_argument("--name", required=True, help="Human-readable document name")
    args = parser.parse_args()

    chunks = process_pdf(args.file, args.name)
    # Output JSON to stdout — embed.js reads this
    print(json.dumps(chunks))
