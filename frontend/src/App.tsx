import React, { useState, useEffect, useRef } from 'react';

// API Configuration
const API_BASE_URL = 'http://localhost:8000';

interface Document {
  filename: string;
  pages: number;
  chunks: number;
}

interface Citation {
  filename: string;
  page: number;
  text: string;
  score: number;
}

interface Message {
  role: 'user' | 'assistant';
  content: string;
  citations?: Citation[];
  loading?: boolean;
}

export default function App() {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [activePdf, setActivePdf] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<number>(1);
  const [messages, setMessages] = useState<Message[]>([]);
  const [query, setQuery] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Fetch documents on load
  useEffect(() => {
    fetchDocuments();
  }, []);

  // Scroll to bottom of chat
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const fetchDocuments = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/documents`);
      if (res.ok) {
        const data = await res.json();
        setDocuments(data);
      }
    } catch (err) {
      console.error("Error fetching documents:", err);
    }
  };

  const handleFileUpload = async (file: File) => {
    if (!file) return;
    setIsUploading(true);
    setUploadStatus('Uploading...');
    
    const formData = new FormData();
    formData.append('file', file);

    try {
      setUploadStatus('Parsing & indexing document...');
      const res = await fetch(`${API_BASE_URL}/upload`, {
        method: 'POST',
        body: formData,
      });
      if (res.ok) {
        setUploadStatus('Ingested successfully!');
        fetchDocuments();
        // Set this PDF as active viewer
        setActivePdf(file.name);
        setActivePage(1);
      } else {
        const errorData = await res.json();
        setUploadStatus(`Error: ${errorData.detail || 'Failed to upload'}`);
      }
    } catch (err) {
      setUploadStatus('Network error during upload');
    } finally {
      setTimeout(() => {
        setIsUploading(false);
        setUploadStatus('');
      }, 3000);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  const handleDeleteDocument = async (filename: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm(`Are you sure you want to delete "${filename}"?`)) return;
    try {
      const res = await fetch(`${API_BASE_URL}/documents/${filename}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setDocuments(documents.filter(d => d.filename !== filename));
        if (activePdf === filename) {
          setActivePdf(null);
        }
      }
    } catch (err) {
      console.error("Error deleting document:", err);
    }
  };

  const handleCitationClick = (filename: string, pageNum: number) => {
    setActivePdf(filename);
    setActivePage(pageNum);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || isGenerating) return;

    const userMessage: Message = { role: 'user', content: query };
    setMessages(prev => [...prev, userMessage]);
    setQuery('');
    setIsGenerating(true);

    // Add placeholder assistant message
    const assistantMessageId = messages.length + 1;
    setMessages(prev => [...prev, { role: 'assistant', content: '', citations: [], loading: true }]);

    try {
      const formData = new FormData();
      formData.append('query', userMessage.content);

      const response = await fetch(`${API_BASE_URL}/chat`, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        throw new Error('Server returned error response');
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      if (!reader) throw new Error('Response body not readable');

      let citations: Citation[] = [];
      let answerText = "";
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        
        // Parse SSE chunks
        const lines = buffer.split('\n');
        // Keep the last incomplete line in buffer
        buffer = lines.pop() || "";

        let currentEvent = "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          if (trimmed.startsWith('event:')) {
            currentEvent = trimmed.slice(6).trim();
          } else if (trimmed.startsWith('data:')) {
            const dataStr = trimmed.slice(5).trim();
            try {
              const data = JSON.parse(dataStr);
              if (currentEvent === 'citations') {
                citations = data;
                setMessages(prev => {
                  const updated = [...prev];
                  const target = updated[updated.length - 1];
                  if (target) {
                    target.citations = citations;
                  }
                  return updated;
                });
              } else if (currentEvent === 'token') {
                answerText += data;
                setMessages(prev => {
                  const updated = [...prev];
                  const target = updated[updated.length - 1];
                  if (target) {
                    target.content = answerText;
                    target.loading = false;
                  }
                  return updated;
                });
              }
            } catch (err) {
              console.error("Error parsing stream token data", err);
            }
          }
        }
      }
    } catch (err) {
      console.error(err);
      setMessages(prev => {
        const updated = [...prev];
        const target = updated[updated.length - 1];
        if (target) {
          target.content = "Failed to communicate with PDF Chatbot API. Please ensure the backend is running.";
          target.loading = false;
        }
        return updated;
      });
    } finally {
      setIsGenerating(false);
    }
  };

  // Basic regex-based custom markdown-to-html helper
  const renderMarkdown = (text: string) => {
    if (!text) return "";
    
    // Replace citations e.g. [1] with interactive badge links
    // First, let's escape tags
    let html = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

    // Replace bold **text**
    html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    
    // Replace lines starting with "- " or "* " as lists
    html = html.replace(/^\s*[-*]\s+(.*)$/gm, '<li>$1</li>');
    
    // Paragraphs
    html = html.replace(/\n\n/g, '<br/><br/>');
    html = html.replace(/\n/g, '<br/>');

    return <div dangerouslySetInnerHTML={{ __html: html }} />;
  };

  return (
    <div className="app-container" style={{ display: 'flex', height: '100vh', width: '100vw', padding: '24px', gap: '24px' }}>
      
      {/* Sidebar Panel */}
      <aside className="glass" style={{ width: '320px', borderRadius: 'var(--radius-lg)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {/* Header */}
        <div style={{ padding: '24px 20px', borderBottom: '1px solid var(--border-glass)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--primary)' }}>
              <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
              <polyline points="14 2 14 8 20 8" />
              <circle cx="10" cy="13" r="2" />
              <path d="m12 15 4 4" />
            </svg>
            <h1 style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '1.25rem', letterSpacing: '-0.025em' }}>PDF ChatBot</h1>
          </div>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginTop: '4px' }}>Context-Aware PDF RAG System</p>
        </div>

        {/* Drag and Drop Upload */}
        <div style={{ padding: '20px' }}>
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className="glass-interactive"
            style={{
              border: '2px dashed var(--border-glass)',
              borderRadius: 'var(--radius-md)',
              padding: '24px 16px',
              textAlign: 'center',
              cursor: 'pointer',
              position: 'relative'
            }}
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={(e) => e.target.files?.[0] && handleFileUpload(e.target.files[0])}
              accept=".pdf"
              style={{ display: 'none' }}
            />
            {isUploading ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                <div className="spinner"></div>
                <span style={{ fontSize: '0.85rem', color: 'var(--primary-hover)' }}>{uploadStatus}</span>
              </div>
            ) : (
              <div>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--text-dim)', marginBottom: '8px' }}>
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <p style={{ fontSize: '0.85rem', fontWeight: 500 }}>Drag PDF here or browse</p>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '4px' }}>Supports documents up to 50MB</p>
              </div>
            )}
          </div>
        </div>

        {/* Documents List */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '0 20px 20px 20px' }}>
          <h2 style={{ fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-dim)', marginBottom: '12px', fontWeight: 600 }}>Active Indexes</h2>
          {documents.length === 0 ? (
            <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.85rem' }}>
              No PDFs uploaded yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {documents.map((doc) => (
                <div
                  key={doc.filename}
                  onClick={() => { setActivePdf(doc.filename); setActivePage(1); }}
                  className="glass-interactive"
                  style={{
                    padding: '12px',
                    borderRadius: 'var(--radius-md)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: activePdf === doc.filename ? 'var(--bg-glass-active)' : 'var(--bg-glass)',
                    borderColor: activePdf === doc.filename ? 'var(--primary)' : 'var(--border-glass)'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', overflow: 'hidden' }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ color: activePdf === doc.filename ? 'var(--primary)' : 'var(--text-muted)' }}>
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <polyline points="14 2 14 8 20 8" />
                    </svg>
                    <div style={{ overflow: 'hidden' }}>
                      <div style={{ fontSize: '0.85rem', fontWeight: 500, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>{doc.filename}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{doc.pages} pages • {doc.chunks} chunks</div>
                    </div>
                  </div>
                  <button
                    onClick={(e) => handleDeleteDocument(doc.filename, e)}
                    style={{ background: 'none', border: 'none', color: 'var(--text-dim)', cursor: 'pointer', padding: '4px' }}
                    className="hover-error"
                    title="Delete index"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Main Workspace (Split / Full Chat) */}
      <main style={{ flex: 1, display: 'flex', gap: '24px', height: '100%', overflow: 'hidden' }}>
        
        {/* PDF Viewer Panel (if active) */}
        {activePdf && (
          <section className="glass animate-fade-in" style={{ flex: 1, borderRadius: 'var(--radius-lg)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-glass)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                  <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                </svg>
                <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>{activePdf}</span>
              </div>
              <button 
                onClick={() => setActivePdf(null)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div style={{ flex: 1, background: '#1c1f26' }}>
              <iframe
                src={`${API_BASE_URL}/pdf/${encodeURIComponent(activePdf)}#page=${activePage}`}
                style={{ width: '100%', height: '100%', border: 'none' }}
                title="PDF document viewer"
              />
            </div>
          </section>
        )}

        {/* Chat Interface Panel */}
        <section className="glass" style={{ width: activePdf ? '450px' : '100%', borderRadius: 'var(--radius-lg)', display: 'flex', flexDirection: 'column', overflow: 'hidden', transition: 'width 0.3s ease' }}>
          {/* Chat Header */}
          <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-glass)', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: documents.length > 0 ? 'var(--success)' : 'var(--text-dim)' }}></div>
            <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>Chat Workspace</span>
          </div>

          {/* Messages Thread */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {messages.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-muted)', textAlign: 'center', padding: '40px' }}>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ color: 'var(--text-dim)', marginBottom: '16px' }}>
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
                <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '6px' }}>Ask anything about your PDFs</h3>
                <p style={{ fontSize: '0.8rem', maxWidth: '300px' }}>Upload one or more PDFs, ask questions, and retrieve information with direct page citations.</p>
              </div>
            ) : (
              messages.map((msg, idx) => (
                <div key={idx} style={{ alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%' }}>
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: '14px',
                      fontSize: '0.9rem',
                      lineHeight: '1.5',
                      background: msg.role === 'user' ? 'var(--primary)' : 'rgba(255, 255, 255, 0.04)',
                      border: msg.role === 'user' ? 'none' : '1px solid var(--border-glass)',
                      color: 'var(--text-main)'
                    }}
                  >
                    {msg.loading ? (
                      <div style={{ display: 'flex', gap: '4px', alignItems: 'center', padding: '4px 0' }}>
                        <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--text-muted)', animation: 'spin 1s infinite alternate' }}></div>
                        <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--text-muted)', animation: 'spin 1s infinite alternate', animationDelay: '0.2s' }}></div>
                        <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--text-muted)', animation: 'spin 1s infinite alternate', animationDelay: '0.4s' }}></div>
                      </div>
                    ) : (
                      renderMarkdown(msg.content)
                    )}
                  </div>
                  
                  {/* Citations List */}
                  {msg.role === 'assistant' && msg.citations && msg.citations.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                      {msg.citations.map((cit, cIdx) => (
                        <div
                          key={cIdx}
                          onClick={() => handleCitationClick(cit.filename, cit.page)}
                          className="glass-interactive"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '4px 8px',
                            borderRadius: '20px',
                            fontSize: '0.75rem',
                            cursor: 'pointer',
                            background: 'rgba(59, 130, 246, 0.08)',
                            border: '1px solid rgba(59, 130, 246, 0.2)'
                          }}
                          title={cit.text}
                        >
                          <span style={{ color: 'var(--primary-hover)', fontWeight: 600 }}>[{cIdx + 1}]</span>
                          <span style={{ maxWidth: '100px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text-muted)' }}>{cit.filename}</span>
                          <span style={{ color: 'var(--text-dim)' }}>p.{cit.page}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Form Panel */}
          <form onSubmit={handleSendMessage} style={{ padding: '20px', borderTop: '1px solid var(--border-glass)', display: 'flex', gap: '10px' }}>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask a question about the documents..."
              disabled={isGenerating || documents.length === 0}
              style={{
                flex: 1,
                padding: '12px 16px',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(0, 0, 0, 0.2)',
                border: '1px solid var(--border-glass)',
                color: 'var(--text-main)',
                fontSize: '0.9rem',
                outline: 'none'
              }}
            />
            <button
              type="submit"
              disabled={isGenerating || !query.trim() || documents.length === 0}
              style={{
                padding: '12px 20px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--primary)',
                border: 'none',
                color: 'white',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '0.9rem',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                opacity: (isGenerating || !query.trim() || documents.length === 0) ? 0.5 : 1
              }}
            >
              Send
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </button>
          </form>
        </section>

      </main>
    </div>
  );
}
