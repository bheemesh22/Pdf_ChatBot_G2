import os
import json
import numpy as np
from pypdf import PdfReader
from google import genai
from google.genai import types
from dotenv import load_dotenv

load_dotenv()

def get_client():
    # Force reload of .env to get the latest key
    load_dotenv(override=True)
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key or "YOUR_GEMINI_API_KEY" in api_key:
        raise ValueError("GEMINI_API_KEY environment variable is not set or is still the placeholder.")
    return genai.Client(api_key=api_key)

class RAGEngine:
    def __init__(self, db_path="vector_store.json"):
        self.db_path = db_path
        self.documents = {}  # filename -> list of chunks
        self.load_db()

    def load_db(self):
        if os.path.exists(self.db_path):
            try:
                with open(self.db_path, "r", encoding="utf-8") as f:
                    self.documents = json.load(f)
            except Exception as e:
                print(f"Error loading vector store: {e}")
                self.documents = {}

    def save_db(self):
        try:
            with open(self.db_path, "w", encoding="utf-8") as f:
                json.dump(self.documents, f, ensure_ascii=False, indent=2)
        except Exception as e:
            print(f"Error saving vector store: {e}")

    def get_embedding(self, text: str) -> list[float]:
        try:
            client = get_client()
            response = client.models.embed_content(
                model="gemini-embedding-001",
                contents=text
            )
            return response.embeddings[0].values
        except Exception as e:
            print("Error generating embedding:")
            import traceback
            traceback.print_exc()
            raise e

    def get_embeddings_batch(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        try:
            client = get_client()
            embeddings = []
            batch_size = 50
            for i in range(0, len(texts), batch_size):
                batch = texts[i:i+batch_size]
                response = client.models.embed_content(
                    model="gemini-embedding-001",
                    contents=batch
                )
                embeddings.extend([e.values for e in response.embeddings])
            return embeddings
        except Exception as e:
            print("Error generating batch embeddings:")
            import traceback
            traceback.print_exc()
            raise e

    def process_pdf(self, file_path: str, filename: str) -> dict:
        """Parses PDF, chunks it, embeds chunks, and saves to database."""
        reader = PdfReader(file_path)
        chunks_to_embed = []
        metadata = [] # stores (page_num, text)
        
        total_pages = len(reader.pages)
        
        for page_idx, page in enumerate(reader.pages):
            page_num = page_idx + 1
            text = page.extract_text() or ""
            
            # Simple recursive chunker (splits by sentences/paragraphs)
            # Target chunk size: ~700 characters, overlap: ~150 characters
            paragraphs = text.split("\n\n")
            current_chunk = ""
            
            for para in paragraphs:
                para = para.strip()
                if not para:
                    continue
                
                if len(current_chunk) + len(para) < 700:
                    current_chunk += "\n" + para if current_chunk else para
                else:
                    if current_chunk:
                        chunks_to_embed.append(current_chunk)
                        metadata.append((page_num, current_chunk))
                    # Overlap logic: keep last ~150 chars
                    overlap = current_chunk[-150:] if len(current_chunk) > 150 else current_chunk
                    current_chunk = overlap + "\n" + para if overlap else para
                    
            if current_chunk:
                chunks_to_embed.append(current_chunk)
                metadata.append((page_num, current_chunk))

        if not chunks_to_embed:
            return {"status": "error", "message": "No text could be extracted from PDF."}

        # Generate Embeddings
        embeddings = self.get_embeddings_batch(chunks_to_embed)
        
        # Store in db structure
        document_data = []
        for i, emb in enumerate(embeddings):
            page_num, chunk_text = metadata[i]
            document_data.append({
                "text": chunk_text,
                "page": page_num,
                "embedding": emb
            })
            
        self.documents[filename] = document_data
        self.save_db()
        
        return {
            "status": "success",
            "filename": filename,
            "total_pages": total_pages,
            "chunks_count": len(document_data)
        }

    def delete_document(self, filename: str):
        if filename in self.documents:
            del self.documents[filename]
            self.save_db()
            return True
        return False

    def list_documents(self) -> list[dict]:
        docs_list = []
        for filename, chunks in self.documents.items():
            if chunks:
                # Find max page number to get total pages
                pages = max(c["page"] for c in chunks)
                docs_list.append({
                    "filename": filename,
                    "pages": pages,
                    "chunks": len(chunks)
                })
        return docs_list

    def similarity_search(self, query: str, top_k=5) -> list[dict]:
        """Performs cosine similarity search against all stored chunks."""
        if not self.documents:
            return []
        
        query_vector = np.array(self.get_embedding(query))
        
        all_results = []
        
        for filename, chunks in self.documents.items():
            for chunk in chunks:
                chunk_vector = np.array(chunk["embedding"])
                
                # Cosine Similarity
                dot_product = np.dot(query_vector, chunk_vector)
                norm_query = np.linalg.norm(query_vector)
                norm_chunk = np.linalg.norm(chunk_vector)
                
                if norm_query > 0 and norm_chunk > 0:
                    similarity = float(dot_product / (norm_query * norm_chunk))
                else:
                    similarity = 0.0
                    
                all_results.append({
                    "filename": filename,
                    "page": chunk["page"],
                    "text": chunk["text"],
                    "score": similarity
                })
                
        # Sort by similarity score descending
        all_results.sort(key=lambda x: x["score"], reverse=True)
        return all_results[:top_k]

    def generate_answer_stream(self, query: str, context_chunks: list[dict]):
        """Generates stream responses from Gemini LLM."""
        try:
            client = get_client()
        except Exception as e:
            yield f"Error: {e}"
            return

        # Prepare context prompt
        context_str = ""
        for idx, chunk in enumerate(context_chunks):
            context_str += f"[{idx+1}] File: {chunk['filename']}, Page: {chunk['page']}\nContent: {chunk['text']}\n\n"
            
        system_instruction = (
            "You are a helpful and intelligent PDF Chatbot assistant.\n"
            "Your task is to answer the user's question based strictly on the provided context source blocks.\n"
            "Keep your answer precise, accurate, and easy to read.\n"
            "For every key fact, detail, or answer part you provide, you MUST attribute it to the source block number using brackets, e.g., [1] or [2].\n"
            "If the answer cannot be found in the provided context, state politely that the document does not contain this information."
        )
        
        prompt = (
            f"Context Information:\n{context_str}\n"
            f"User Question: {query}\n"
            f"Answer:"
        )
        
        try:
            response_stream = client.models.generate_content_stream(
                model="gemini-2.5-flash",
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    temperature=0.3
                )
            )
            for chunk in response_stream:
                if chunk.text:
                    yield chunk.text
        except Exception as e:
            yield f"\n[Error generating answer: {e}]"
