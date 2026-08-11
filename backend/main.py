import os
import shutil
import json
from fastapi import FastAPI, UploadFile, File, Form, HTTPException  
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from rag_engine import RAGEngine 

app = FastAPI(title="PDF Chatbot RAG API")

# Enable CORS for frontend development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # In production, restrict this to the frontend origin
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Directory to store uploaded files permanently
STORAGE_DIR = "storage"
os.makedirs(STORAGE_DIR, exist_ok=True)

# Initialize RAGEngine
rag = RAGEngine()

@app.get("/health")
def health():
    return {"status": "ok"}

@app.get("/documents")
def list_documents():
    return rag.list_documents()

@app.delete("/documents/{filename}")
def delete_document(filename: str):
    success = rag.delete_document(filename)
    if not success:
        raise HTTPException(status_code=404, detail="Document not found")
    # Also delete the physical file from storage
    file_path = os.path.join(STORAGE_DIR, filename)
    if os.path.exists(file_path):
        os.remove(file_path)
    return {"status": "deleted", "filename": filename}

@app.get("/pdf/{filename}")
def get_pdf(filename: str):
    file_path = os.path.join(STORAGE_DIR, filename)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File not found")
    from fastapi.responses import FileResponse
    return FileResponse(file_path, media_type="application/pdf")

@app.post("/upload")
async def upload_pdf(file: UploadFile = File(...)):
    if not file.filename.endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported")
    
    file_path = os.path.join(STORAGE_DIR, file.filename)
    try:
        # Save file to permanent storage
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
            
        # Ingest file
        result = rag.process_pdf(file_path, file.filename)
        
        if result["status"] == "error":
            if os.path.exists(file_path):
                os.remove(file_path)
            raise HTTPException(status_code=500, detail=result["message"])
            
        return result
    except Exception as e:
        import traceback
        traceback.print_exc()
        if os.path.exists(file_path):
            os.remove(file_path)
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/chat")
def chat(query: str = Form(...)):
    """SSE endpoint returning citations then streaming the generated response."""
    # Find citations
    citations = rag.similarity_search(query, top_k=4)
    
    # We yield SSE formatted lines
    def event_generator():
        # 1. Send Citations
        citations_data = [
            {"filename": c["filename"], "page": c["page"], "text": c["text"], "score": c["score"]}
            for c in citations
        ]
        yield f"event: citations\ndata: {json.dumps(citations_data)}\n\n"
        
        # 2. Stream Answer Tokens
        for token in rag.generate_answer_stream(query, citations):
            # Encode token to ensure special characters/newlines are handled in SSE format
            yield f"event: token\ndata: {json.dumps(token)}\n\n"
            
        yield "event: end\ndata: {}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")
