/**
 * embed.js — Generate embeddings for parsed chunks and store in Supabase.
 *
 * Usage:
 *   node ingestion/embed.js --file ./docs/report.pdf --name "Board Report Q2"
 *   node ingestion/embed.js --file ./chats/ops.txt --name "Ops Chat June" --type whatsapp
 *
 * Flow:
 *   1. Run the right Python parser to get chunks (JSON)
 *   2. For each chunk, call OpenAI to get a 1536-dim embedding
 *   3. Store chunk text + embedding in Supabase
 */

import 'dotenv/config';
import { execSync } from 'child_process';
import { createClient } from '@supabase/supabase-js';
import OpenAI from 'openai';
import { parseArgs } from 'util';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Parse CLI args
const { values } = parseArgs({
  options: {
    file: { type: 'string' },
    name: { type: 'string' },
    type: { type: 'string', default: 'pdf' }, // 'pdf' | 'whatsapp'
  }
});

if (!values.file || !values.name) {
  console.error('Usage: node ingestion/embed.js --file <path> --name <doc name> [--type pdf|whatsapp]');
  process.exit(1);
}

async function getEmbedding(text) {
  const response = await openai.embeddings.create({
    model: 'text-embedding-3-small',
    input: text,
  });
  return response.data[0].embedding;
}

async function embedAndStore(chunks, documentName, sourceType) {
  console.log(`\nEmbedding ${chunks.length} chunks for "${documentName}"...`);

  // Register the document
  const { data: doc, error: docError } = await supabase
    .from('documents')
    .insert({ name: documentName, source_type: sourceType })
    .select()
    .single();

  if (docError) throw new Error(`Failed to create document record: ${docError.message}`);
  console.log(`Document registered with ID: ${doc.id}`);

  // Embed chunks in batches of 20 to avoid rate limits
  const BATCH_SIZE = 20;
  let stored = 0;

  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE);

    const rows = await Promise.all(
      batch.map(async (chunk) => {
        const embedding = await getEmbedding(chunk.content);
        return {
          document_id: doc.id,
          document_name: documentName,
          chunk_index: chunk.chunk_index,
          content: chunk.content,
          embedding,
        };
      })
    );

    const { error } = await supabase.from('chunks').insert(rows);
    if (error) throw new Error(`Failed to store chunks: ${error.message}`);

    stored += batch.length;
    console.log(`  Stored ${stored}/${chunks.length} chunks`);
  }

  console.log(`\nDone. "${documentName}" is now searchable in Kuzana Brain.`);
}

async function main() {
  const { file, name, type } = values;

  // Run the right Python parser
  const parserScript = type === 'whatsapp'
    ? 'ingestion/parse_whatsapp.py'
    : 'ingestion/parse_pdf.py';

  console.log(`Parsing ${file} with ${parserScript}...`);

  let chunks;
  try {
    const output = execSync(
      `python ${parserScript} --file "${file}" --name "${name}"`,
      { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'inherit'] }
    );
    chunks = JSON.parse(output);
  } catch (err) {
    console.error('Parser failed:', err.message);
    process.exit(1);
  }

  if (!chunks.length) {
    console.error('No chunks produced — check the file and try again.');
    process.exit(1);
  }

  await embedAndStore(chunks, name, type);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
