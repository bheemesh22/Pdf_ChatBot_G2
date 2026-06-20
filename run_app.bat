@echo off
echo ===================================================
echo Starting PDF Chatbot Application...
echo ===================================================

echo Starting FastAPI Backend...
start "PDF Chatbot Backend" cmd /k "cd backend && venv\Scripts\activate && uvicorn main:app --reload --port 8000"

echo Starting Vite React Frontend...
start "PDF Chatbot Frontend" cmd /k "cd frontend && npm run dev"

echo.
echo Both servers have been launched in separate terminal windows!
echo - Backend API: http://localhost:8000
echo - Frontend UI: http://localhost:5173
echo.
pause
