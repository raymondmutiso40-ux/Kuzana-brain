/**
 * rag.js — The core retrieval-augmented generation engine.
 *
 * Given a plain-English question:
 *   1. Embed the question
 *   2. Semantic search against Supabase chunks
 *   3. Feed top chunks + question to Claude
 *   4. Return answer with source citations
 */

import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

/**
 * Embed the user's question using the same model used during ingestion.
 * Must match — you can't mix embedding models.
 */
async function embedQuery(question) {
  const response = await openai.embeddings.create({
    model: 'text-embedding-3-small',
    input: question,
  });
  return response.data[0].embedding;
}

/**
 * Find the most semantically similar chunks to the question.
 * Uses the match_chunks SQL function defined in supabase_setup.sql.
 */
async function retrieveChunks(queryEmbedding, matchCount = 5) {
  const { data, error } = await supabase.rpc('match_chunks', {
    query_embedding: queryEmbedding,
    match_count: matchCount,
  });

  if (error) throw new Error(`Retrieval failed: ${error.message}`);
  return data;
}

/**
 * Build a prompt that gives Claude the retrieved context and asks for a
 * grounded, cited answer. Claude is instructed to refuse to answer if the
 * context doesn't contain relevant information — no hallucination.
 */
function buildPrompt(question, chunks) {
  const contextBlocks = chunks.map((chunk, i) =>
    `[Source ${i + 1}: ${chunk.document_name}]\n${chunk.content}`
  ).join('\n\n---\n\n');

  return `You are Kuzana Brain, an internal knowledge assistant for Kuzana, a Kenyan SME accelerator.

Your job is to answer questions using ONLY the context documents provided below. 

Rules:
- If the answer is in the context, give a clear, direct answer and cite the source document(s) by name.
- If the context does not contain enough information to answer the question, say so clearly. Do not guess.
- Keep answers concise and practical — these are busy founders and team members.
- Format citations like: (Source: Document Name)

CONTEXT DOCUMENTS:
---
${contextBlocks}
---

QUESTION: ${question}

Answer:`;
}

/**
 * Main function: question → answer with citations.
 * Returns { answer, sources } where sources is a list of document names cited.
 */
export async function ask(question) {
  // Step 1: embed the question
  const queryEmbedding = await embedQuery(question);

  // Step 2: retrieve relevant chunks
  const chunks = await retrieveChunks(queryEmbedding, 5);

  if (!chunks || chunks.length === 0) {
    return {
      answer: "I couldn't find any relevant documents to answer that question. Try ingesting more documents or rephrasing your question.",
      sources: [],
    };
  }

  // Step 3: generate answer with Claude
  const prompt = buildPrompt(question, chunks);

  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1024,
    messages: [{ role: 'user', content: prompt }],
  });

  const answer = message.content[0].text;

  // Step 4: extract unique source names for the UI
  const sources = [...new Set(chunks.map(c => c.document_name))];

  return { answer, sources };
}
