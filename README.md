# PDF ChatBot (RAG Engine)

A full-stack Retrieve-and-Answer (RAG) system built with **FastAPI** (Backend) and **React + TypeScript + Vite** (Frontend). This application allows users to upload PDF documents, parse and index them, and have conversational Q&A sessions using the Google Gemini model .

---

## Features

- **PDF Parsing & Extraction:** Extracts text and content from uploaded PDF files.
- **RAG (Retrieval-Augmented Generation) Pipeline:** Performs semantic search/vector chunk matching to find context relevant to user questions.
- **Interactive Chat Interface:** Sleek web interface for seamless communication with the AI chatbot based on PDF contents.
- **Gemini Integration:** Powered by Google's state-of-the-art Gemini LLM via the `google-genai` SDK.
- **Quick Setup Scripts:** Batch scripts are provided to spin up both client and server applications simultaneously.

---

## Project Structure

```text
Pdf_ChatBot_G2/
├── backend/                  # FastAPI Application
│   ├── main.py               # API Endpoints (FastAPI)
│   ├── rag_engine.py         # PDF processing, chunking, and Gemini integration
│   ├── requirements.txt      # Python dependencies
│   ├── .env.example          # Environment variables template
│   └── storage/              # Directory for parsed PDFs (git-ignored)
├── frontend/                 # React + TypeScript Web App
│   ├── src/                  # Components and source files
│   ├── index.html
│   ├── package.json
│   └── tsconfig.json
├── run_app.bat               # Windows batch script to launch the app
├── .gitignore                # Root gitignore file
└── README.md                 # Project documentation (this file)
```

---

## Getting Started

### Prerequisites

- **Python** 3.8 or higher installed on your system.
- **Node.js** (v18+) and **npm** installed.
- **Google Gemini API Key**: Obtain one from [Google AI Studio](https://aistudio.google.com/).

### Installation & Setup

#### 1. Backend Setup
1. Open a terminal in the `backend` directory.
2. Create a virtual environment:
   ```bash
   python -m venv venv
   ```
3. Activate the virtual environment:
   - **Windows (PowerShell):** `venv\Scripts\Activate.ps1`
   - **Windows (CMD):** `venv\Scripts\activate.bat`
   - **macOS/Linux:** `source venv/bin/activate`
4. Install python dependencies:
   ```bash
   pip install -r requirements.txt
   ```
5. Create a `.env` file from the `.env.example` template:
   ```bash
   cp .env.example .env
   ```
6. Add your Gemini API key in the `backend/.env` file:
   ```env
   GEMINI_API_KEY=your_actual_gemini_api_key
   ```

#### 2. Frontend Setup
1. Open a terminal in the `frontend` directory.
2. Install npm dependencies:
   ```bash
   npm install
   ```

---

## Running the Application

### Option A: Using the Windows Batch script (Easiest)
Double-click `run_app.bat` in the root folder, or run it in the terminal:
```cmd
.\run_app.bat
```
This automatically starts both the backend FastAPI server (on http://localhost:8000) and the frontend Vite server (on http://localhost:5173).

### Option B: Running Manually

#### Start Backend:
```bash
cd backend
# Make sure your virtual environment is active
uvicorn main:app --reload --port 8000
```

#### Start Frontend:
```bash
cd frontend
npm run dev
```

---

## Technologies Used

- **Backend:** FastAPI, Python, PyPDF, `google-genai` SDK, Numpy
- **Frontend:** React, TypeScript, Vite, Vanilla CSS
- **Model:** Google Gemini
