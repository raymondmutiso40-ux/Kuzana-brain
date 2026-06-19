/**
 * api/index.js — Express server exposing Kuzana Brain endpoints.
 *
 * Endpoints:
 *   POST /ask         — ask a question, get a cited answer
 *   POST /ingest      — upload a file to ingest (multipart form)
 *   GET  /documents   — list all ingested documents
 *   GET  /health      — health check
 */

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { execSync } from 'child_process';
import { writeFileSync, unlinkSync } from 'fs';
import { createClient } from '@supabase/supabase-js';
import { ask } from '../retrieval/rag.js';

const app = express();
const PORT = process.env.PORT || 3001;

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// ── Health check ──────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'Kuzana Brain' });
});

// ── Ask a question ────────────────────────────────────────────────
app.post('/ask', async (req, res) => {
  const { question } = req.body;

  if (!question || !question.trim()) {
    return res.status(400).json({ error: 'question is required' });
  }

  try {
    console.log(`[ask] "${question}"`);
    const result = await ask(question);
    res.json(result);
  } catch (err) {
    console.error('[ask] error:', err);
    res.status(500).json({ error: 'Failed to generate answer. Check your API keys and Supabase connection.' });
  }
});

// ── Ingest a file ─────────────────────────────────────────────────
// Accepts base64-encoded file in JSON body for simplicity.
// For production, switch to multipart upload (multer).
app.post('/ingest', async (req, res) => {
  const { fileName, fileBase64, documentName, fileType } = req.body;

  if (!fileBase64 || !documentName) {
    return res.status(400).json({ error: 'fileBase64 and documentName are required' });
  }

  const type = fileType || 'pdf';
  const ext = type === 'whatsapp' ? 'txt' : 'pdf';
  const tempPath = `/tmp/kuzana_ingest_${Date.now()}.${ext}`;

  try {
    // Write temp file
    const buffer = Buffer.from(fileBase64, 'base64');
    writeFileSync(tempPath, buffer);

    const parserScript = type === 'whatsapp'
      ? 'ingestion/parse_whatsapp.py'
      : 'ingestion/parse_pdf.py';

    // Parse
    const output = execSync(
      `python ${parserScript} --file "${tempPath}" --name "${documentName}"`,
      { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'inherit'] }
    );
    const chunks = JSON.parse(output);

    if (!chunks.length) {
      return res.status(422).json({ error: 'No content extracted from file.' });
    }

    // Inline embedding import to avoid circular deps
    const { embedAndStore } = await import('../ingestion/embed_fn.js');
    await embedAndStore(chunks, documentName, type);

    res.json({ success: true, chunksStored: chunks.length, documentName });
  } catch (err) {
    console.error('[ingest] error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    try { unlinkSync(tempPath); } catch {}
  }
});

// ── List documents ────────────────────────────────────────────────
app.get('/documents', async (req, res) => {
  const { data, error } = await supabase
    .from('documents')
    .select('id, name, source_type, created_at')
    .order('created_at', { ascending: false });

  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// ── Start ─────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\nKuzana Brain API running on http://localhost:${PORT}`);
  console.log('Endpoints:');
  console.log(`  GET  /health`);
  console.log(`  POST /ask        { question: "..." }`);
  console.log(`  POST /ingest     { fileBase64, documentName, fileType }`);
  console.log(`  GET  /documents`);
});
