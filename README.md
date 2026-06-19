# Kuzana Brain

Institutional knowledge system for Kuzana. Ask any question in plain English, get a cited answer sourced from internal documents.

## Stack

- **Runtime**: Node.js / Next.js (consistent with your CareLink Pro setup)
- **Embeddings**: OpenAI `text-embedding-3-small` (cheap, fast, great quality)
- **Vector DB**: Supabase pgvector (Postgres — you already know it)
- **LLM**: Claude claude-sonnet-4-6 (via Anthropic SDK)
- **Document parsing**: Python microservice (pdfplumber, pypdf)

## Project Structure

```
kuzana-brain/
├── ingestion/          # Document parsing + chunking + embedding
│   ├── parse_pdf.py    # PDF → clean text chunks
│   ├── parse_whatsapp.py
│   └── embed.js        # Chunks → embeddings → Supabase
├── retrieval/
│   └── rag.js          # Query → semantic search → Claude answer
├── api/
│   └── index.js        # Express API (ask, ingest endpoints)
├── interface/
│   └── index.html      # Simple chat UI for MVP demo
├── supabase_setup.sql  # Run once to set up your DB schema
├── .env.example
└── package.json
```

## MVP Scope (Stage 1 — 8 days)

- [x] PDF ingestion: extract → chunk → embed → store
- [x] RAG query: semantic search → Claude cited answer
- [x] Basic chat UI for screen recording demo
- [ ] WhatsApp export parsing (add after PDF works)
- [ ] Access control (add before Stage 2)
- [ ] Admin panel (add before Stage 2)

## Quick Start

```bash
# 1. Install JS dependencies
npm install

# 2. Install Python dependencies
pip install pdfplumber pypdf

# 3. Copy env and fill in your keys
cp .env.example .env

# 4. Run Supabase setup SQL in your Supabase dashboard

# 5. Ingest a test PDF
node ingestion/embed.js --file ./test.pdf --name "test-doc"

# 6. Start the API
node api/index.js

# 7. Open interface/index.html in your browser
```
