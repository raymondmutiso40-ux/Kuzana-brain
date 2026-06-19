/**
 * embed_fn.js — Shared embedding+storage function used by both the CLI and API.
 */

import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import OpenAI from 'openai';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

async function getEmbedding(text) {
  const response = await openai.embeddings.create({
    model: 'text-embedding-3-small',
    input: text,
  });
  return response.data[0].embedding;
}

export async function embedAndStore(chunks, documentName, sourceType) {
  const { data: doc, error: docError } = await supabase
    .from('documents')
    .insert({ name: documentName, source_type: sourceType })
    .select()
    .single();

  if (docError) throw new Error(`Failed to create document record: ${docError.message}`);

  const BATCH_SIZE = 20;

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
  }
}
