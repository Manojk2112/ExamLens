import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import Peer from 'simple-peer';
import { ShieldAlert, AlertTriangle, MonitorPlay, Users, CheckCircle, Settings, BrainCircuit, X } from 'lucide-react';

const SERVER_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:5000';

// Video component to handle stream assignment
const VideoStream = ({ stream, isFlagged }) => {
  const videoRef = useRef(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted
      className={`w-full h-full object-cover rounded-lg ${isFlagged ? 'border-4 border-danger shadow-[0_0_20px_rgba(239,68,68,0.5)]' : 'border border-gray-700'}`}
    />
  );
};

export default function HostDashboard() {
  const [socket, setSocket] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [students, setStudents] = useState([]); // { socketId, name, rollNumber, stream, flagged, malpractice, alerts: [], violationsCount: 0 }
  const [alertsLog, setAlertsLog] = useState([]);

  const [strictMaxViolations, setStrictMaxViolations] = useState(3);
  const [strictAction, setStrictAction] = useState('Lock Screen');
  const [showSettings, setShowSettings] = useState(false);

  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const [aiSummary, setAiSummary] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const peersRef = useRef({});
  const strictConfigRef = useRef({ max: 3, action: 'Lock Screen', sessionId: null });

  useEffect(() => {
    strictConfigRef.current = { max: strictMaxViolations, action: strictAction, sessionId };
  }, [strictMaxViolations, strictAction, sessionId]);

  useEffect(() => {
    const newSocket = io(SERVER_URL);
    setSocket(newSocket);

    return () => newSocket.disconnect();
  }, []);

  useEffect(() => {
    if (!socket) return;

    socket.on('student-joined', (studentInfo) => {
      setStudents(prev => {
        if (prev.find(s => s.socketId === studentInfo.socketId)) return prev;
        return [...prev, { ...studentInfo, stream: null, alerts: [], malpractice: false, violationsCount: 0, lastAlertType: null, focusLost: false }];
      });
    });

    socket.on('student-rejoined', (studentInfo) => {
      setStudents(prev => prev.map(s => {
        if (s.rollNumber === studentInfo.rollNumber) {
          return { ...s, socketId: studentInfo.socketId, stream: null };
        }
        return s;
      }));
    });

    socket.on('student-left', ({ studentId }) => {
      setStudents(prev => prev.filter(s => s.socketId !== studentId));
      if (peersRef.current[studentId]) {
        peersRef.current[studentId].destroy();
        delete peersRef.current[studentId];
      }
    });

    socket.on('signal', ({ senderId, signalData }) => {
      let peer = peersRef.current[senderId];

      if (!peer) {
        // Create new peer to receive stream
        peer = new Peer({
          initiator: false,
          trickle: true,
          config: {
            iceServers: [
              { urls: 'stun:stun.relay.metered.ca:80' },
              { urls: 'turn:global.relay.metered.ca:80', username: '17300e2145863e05fce98c1e', credential: '/+mNbsxqZVsNDrAw' },
              { urls: 'turn:global.relay.metered.ca:80?transport=tcp', username: '17300e2145863e05fce98c1e', credential: '/+mNbsxqZVsNDrAw' },
              { urls: 'turn:global.relay.metered.ca:443', username: '17300e2145863e05fce98c1e', credential: '/+mNbsxqZVsNDrAw' },
              { urls: 'turns:global.relay.metered.ca:443?transport=tcp', username: '17300e2145863e05fce98c1e', credential: '/+mNbsxqZVsNDrAw' },
            ]
          }
        });

        peer.on('signal', signal => {
          socket.emit('signal', { targetId: senderId, signalData: signal });
        });

        peer.on('stream', stream => {
          setStudents(prev => prev.map(s =>
            s.socketId === senderId ? { ...s, stream } : s
          ));
        });

        peersRef.current[senderId] = peer;
      }

      peer.signal(signalData);
    });

    socket.on('alert', (alertData) => {
      setAlertsLog(prev => [alertData, ...prev]);

      // Auto-enlarge on overlay or focus-loss events
      const autoFocusTypes = ['Overlay Detected', 'WINDOW_BLUR', 'TAB_HIDDEN', 'Exited Fullscreen'];
      if (autoFocusTypes.includes(alertData.type)) {
        setSelectedStudentId(alertData.studentId);
      }

      setStudents(prev => prev.map(s => {
        if (s.socketId === alertData.studentId) {
          const newAlerts = [...(s.alerts || []), alertData];
          const isRealViolation = alertData.type !== 'Host Action' && alertData.type !== 'Network Event';
          const violationsCount = isRealViolation ? (s.violationsCount || 0) + 1 : (s.violationsCount || 0);

          if (isRealViolation && violationsCount === strictConfigRef.current.max) {
            // Auto enforce
            if (socket && strictConfigRef.current.sessionId) {
              socket.emit('enforce-action', {
                sessionId: strictConfigRef.current.sessionId,
                studentId: s.socketId,
                action: strictConfigRef.current.action
              });
              setAlertsLog(logs => [{
                studentId: s.socketId,
                studentName: s.name,
                rollNumber: s.rollNumber,
                type: 'Host Action',
                message: `System Auto-Enforced: ${strictConfigRef.current.action} (Exceeded ${strictConfigRef.current.max} violations)`,
                timestamp: new Date().toISOString()
              }, ...logs]);
            }
          }

          const isFocusLost = alertData.type === 'WINDOW_BLUR' || alertData.type === 'TAB_HIDDEN';
          return { ...s, flagged: true, alerts: newAlerts, violationsCount, lastAlertType: alertData.type, focusLost: isFocusLost || s.focusLost };
        }
        return s;
      }));

      console.warn('Alert:', alertData);
    });

  }, [socket]);

  const createSession = () => {
    if (socket) {
      socket.emit('create-session', (response) => {
        setSessionId(response.sessionId);
      });
    }
  };

  const handleOverride = (studentId, action) => {
    setStudents(prev => prev.map(s => {
      if (s.socketId === studentId) {
        let updatedStudent = { ...s };
        if (action === 'resume' || action === 'ignore') {
          updatedStudent.flagged = false;
          updatedStudent.malpractice = false;
        } else if (action === 'malpractice') {
          updatedStudent.malpractice = true;
          // Keep them flagged but now they are marked with malpractice
        }
        return updatedStudent;
      }
      return s;
    }));

    const actionMessages = {
      'resume': 'Manual override by invigilator: Allowed / Resumed Exam',
      'ignore': 'Manual override by invigilator: Warning Ignored',
      'malpractice': 'Manual override by invigilator: Malpractice Confirmed'
    };

    const student = students.find(s => s.socketId === studentId);
    if (student) {
      setAlertsLog(prev => [{
        studentId,
        studentName: student.name,
        rollNumber: student.rollNumber || 'Unknown',
        type: 'Host Action',
        message: actionMessages[action],
        timestamp: new Date().toISOString()
      }, ...prev]);

      if (socket && sessionId) {
        if (action === 'resume') {
          socket.emit('enforce-action', { sessionId, studentId, action: 'Unlock Screen' });
        } else if (action === 'malpractice') {
          socket.emit('enforce-action', { sessionId, studentId, action: 'Lock Screen' });
        }
      }
    }
  };

  const generateAiSummary = async (student) => {
    if (!student || !student.alerts) return;
    setIsAnalyzing(true);
    setAiSummary('');
    try {
      const logsText = student.alerts.map(a => `[${new Date(a.timestamp).toLocaleTimeString()}] ${a.type}: ${a.message}`).join('\n');
      if (!logsText) {
        setAiSummary('No alerts to analyze for this student.');
        setIsAnalyzing(false);
        return;
      }
      const prompt = `Analyze the following activity log for student ${student.name} during an online exam. Are they likely cheating? Be concise.\n\n${logsText}`;

      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent?key=AIzaSyAF3GwFbBr-gItW18DhK0lVhbarT5aUjsA', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      });
      const data = await response.json();
      if (data.candidates && data.candidates[0]) {
        setAiSummary(data.candidates[0].content.parts[0].text);
      } else {
        setAiSummary('Failed to generate summary.');
      }
    } catch (err) {
      console.error(err);
      setAiSummary('Error generating summary.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Split students into flagged (top focus) and normal
  const flaggedStudents = students.filter(s => s.flagged);
  const normalStudents = students.filter(s => !s.flagged);
  const selectedStudent = students.find(s => s.socketId === selectedStudentId);

  return (
    <div className="min-h-screen bg-background text-white p-6 flex flex-col">
      <header className="flex justify-between items-center mb-6 glass-panel p-4 rounded-xl">
        <div className="flex items-center gap-3">
          <ShieldAlert className="text-primary w-8 h-8" />
          <h1 className="text-2xl font-bold">Invigilator Dashboard</h1>
        </div>

        {!sessionId ? (
          <button
            onClick={createSession}
            className="bg-primary hover:bg-blue-600 px-6 py-2 rounded-lg font-semibold transition-colors flex items-center gap-2"
          >
            <MonitorPlay className="w-5 h-5" />
            Start New Session
          </button>
        ) : (
          <div className="flex items-center gap-4">
            <button
              onClick={() => setShowSettings(true)}
              className="flex items-center gap-2 bg-gray-800 hover:bg-gray-700 px-4 py-2 rounded-lg border border-gray-700 transition-colors"
            >
              <Settings className="w-5 h-5 text-gray-400" />
              <span className="hidden sm:inline">Strict Mode</span>
            </button>
            <div className="flex items-center gap-2 bg-gray-800 px-4 py-2 rounded-lg border border-gray-700">
              <span className="text-gray-400">Session Code:</span>
              <span className="text-2xl font-mono font-bold tracking-wider text-green-400">{sessionId}</span>
            </div>
            <div className="flex items-center gap-2 bg-gray-800 px-4 py-2 rounded-lg border border-gray-700">
              <Users className="w-5 h-5 text-gray-400" />
              <span className="font-bold">{students.length}</span>
            </div>
          </div>
        )}
      </header>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Main Grid View */}
        <div className="lg:col-span-3 flex flex-col gap-6">

          {/* Smart Focus Area */}
          {flaggedStudents.length > 0 && (
            <div className="glass-panel p-4 rounded-xl border border-danger/50 animate-pulse-border">
              <h2 className="text-xl font-bold text-danger mb-4 flex items-center gap-2">
                <AlertTriangle />
                Smart Focus: Suspicious Activity Detected
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {flaggedStudents.map(student => (
                  <div key={student.socketId} className="relative bg-surface rounded-lg overflow-hidden group">
                    <div className="aspect-video bg-gray-900 relative">
                      {student.stream ? (
                        <VideoStream stream={student.stream} isFlagged={true} />
                      ) : (
                        <div className="flex items-center justify-center h-full text-gray-500">Connecting stream...</div>
                      )}

                      {/* Overlay Info */}
                      <div className="absolute top-0 left-0 right-0 bg-gradient-to-b from-black/80 to-transparent p-3 flex justify-between items-start">
                        <div className="flex flex-col gap-1">
                          <span className={`font-bold text-white px-2 py-1 rounded flex items-center gap-2 ${student.malpractice ? 'bg-purple-600' : 'bg-danger/80'}`}>
                            <AlertTriangle className="w-4 h-4" />
                            {student.name} ({student.rollNumber || 'Unknown'})
                          </span>
                          {student.malpractice && (
                            <span className="text-xs font-bold text-purple-300 bg-purple-900/50 px-2 py-1 rounded w-fit border border-purple-500/30">
                              MALPRACTICE CONFIRMED
                            </span>
                          )}
                        </div>
                        <div className="flex flex-col gap-2">
                          {!student.malpractice && (
                            <>
                              <button
                                onClick={() => handleOverride(student.socketId, 'resume')}
                                className="bg-success/80 hover:bg-success px-3 py-1.5 rounded text-sm text-white font-semibold transition-colors"
                              >
                                Allow / Resume
                              </button>
                              <button
                                onClick={() => {
                                  setSelectedStudentId(student.socketId);
                                  generateAiSummary(student);
                                }}
                                className="bg-blue-600/80 hover:bg-blue-500 px-3 py-1.5 rounded text-sm text-white font-semibold transition-colors mt-2 flex items-center gap-1 justify-center"
                              >
                                <BrainCircuit className="w-4 h-4" /> Analyze
                              </button>
                              <button
                                onClick={() => handleOverride(student.socketId, 'malpractice')}
                                className="bg-purple-600/80 hover:bg-purple-500 px-3 py-1.5 rounded text-sm text-white font-semibold transition-colors mt-2"
                              >
                                Confirm Malpractice
                              </button>
                            </>
                          )}
                          {student.malpractice && (
                            <button
                              onClick={() => handleOverride(student.socketId, 'resume')}
                              className="bg-gray-700/80 hover:bg-gray-600 px-3 py-1.5 rounded text-sm text-gray-200 transition-colors"
                            >
                              Undo / Resume
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Normal Grid */}
          <div className="glass-panel p-4 rounded-xl flex-1">
            <h2 className="text-xl font-bold mb-4 text-gray-300 flex items-center gap-2">
              <CheckCircle className="text-success w-5 h-5" />
              Active Monitored Students
            </h2>
            {normalStudents.length === 0 ? (
              <div className="h-64 flex items-center justify-center border-2 border-dashed border-gray-700 rounded-xl text-gray-500">
                No active students. Share the session code to begin.
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                {normalStudents.map(student => (
                  <div key={student.socketId} className="bg-surface rounded-lg overflow-hidden border border-gray-700 relative">
                    <div className="aspect-video bg-gray-900">
                      {student.stream ? (
                        <VideoStream stream={student.stream} isFlagged={false} />
                      ) : (
                        <div className="flex items-center justify-center h-full text-gray-500 text-sm">Waiting for stream...</div>
                      )}
                    </div>
                    <div className="p-2 bg-gray-800 text-sm font-medium truncate flex justify-between items-center">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <span>{student.name}</span>
                          {student.focusLost && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-400 border border-orange-500/30">
                              FOCUS LOST
                            </span>
                          )}
                        </div>
                        <span className="text-gray-400 text-xs">{student.rollNumber || 'Unknown'}</span>
                      </div>
                      <button
                        onClick={() => {
                          setSelectedStudentId(student.socketId);
                          generateAiSummary(student);
                        }}
                        className="p-1.5 bg-gray-700 hover:bg-primary/50 rounded-lg transition-colors text-gray-300 hover:text-white"
                        title="View Timeline & AI Analysis"
                      >
                        <BrainCircuit className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Sidebar Log */}
        <div className="glass-panel p-4 rounded-xl flex flex-col h-full max-h-[80vh]">
          <h2 className="text-xl font-bold mb-4 flex items-center gap-2 text-warning">
            <ShieldAlert className="w-5 h-5" />
            Activity Log
          </h2>
          <div className="flex-1 overflow-y-auto space-y-3 pr-2">
            {alertsLog.length === 0 ? (
              <p className="text-gray-500 text-sm italic text-center mt-10">No alerts recorded yet.</p>
            ) : (
              alertsLog.map((log, i) => {
                const isFocusAlert = log.type === 'WINDOW_BLUR' || log.type === 'TAB_HIDDEN';
                const isOverlay = log.type === 'Overlay Detected';
                const isFullscreen = log.type === 'Exited Fullscreen';
                const isHostAction = log.type === 'Host Action';
                const borderColor = isFocusAlert ? 'border-orange-500/50' : isOverlay || isFullscreen ? 'border-danger/50' : isHostAction ? 'border-primary/50' : 'border-gray-700';
                const typeColor = isFocusAlert ? 'text-orange-400' : isOverlay || isFullscreen ? 'text-danger' : isHostAction ? 'text-primary' : 'text-danger';
                return (
                  <div key={i} className={`bg-gray-800/50 border ${borderColor} p-3 rounded-lg text-sm`}>
                    <div className="flex justify-between items-start mb-1">
                      <span className={`font-bold ${isHostAction ? 'text-primary' : 'text-danger'}`}>
                        {log.studentName} <span className="text-gray-400 text-xs">({log.rollNumber || 'Unknown'})</span>
                      </span>
                      <span className="text-xs text-gray-500">{new Date(log.timestamp).toLocaleTimeString()}</span>
                    </div>
                    {(isFocusAlert || isOverlay || isFullscreen) && (
                      <p className="font-semibold text-white mb-1">
                        ⚠️ {log.studentName} {isFocusAlert ? 'switched window / left exam tab' : isFullscreen ? 'exited fullscreen' : 'unusual on-screen activity detected'}
                      </p>
                    )}
                    <p className="text-gray-300 text-xs">{log.message}</p>
                    <span className={`inline-block mt-2 text-xs px-2 py-1 rounded-full ${typeColor} bg-gray-700`}>
                      {log.type}
                    </span>
                    {log.screenshot && (
                      <div className="mt-3">
                        <img src={log.screenshot} alt="Evidence" className="w-full rounded border border-gray-600 shadow-md" />
                        <p className="text-[10px] text-gray-500 mt-1">Auto-captured evidence</p>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-surface border border-gray-700 rounded-xl max-w-md w-full p-6 relative">
            <button onClick={() => setShowSettings(false)} className="absolute top-4 right-4 text-gray-400 hover:text-white">
              <X className="w-6 h-6" />
            </button>
            <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">
              <Settings className="text-primary" /> Strict Mode Config
            </h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-400 mb-1">Max Violations Allowed</label>
                <input
                  type="number"
                  min="1" max="10"
                  value={strictMaxViolations}
                  onChange={e => setStrictMaxViolations(parseInt(e.target.value) || 3)}
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-400 mb-1">Action on Limit Exceeded</label>
                <select
                  value={strictAction}
                  onChange={e => setStrictAction(e.target.value)}
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-primary"
                >
                  <option value="Lock Screen">Lock Screen</option>
                  <option value="Auto-Submit">Auto-Submit Exam</option>
                </select>
              </div>
              <p className="text-xs text-gray-500 mt-4">
                If a student's violations exceed the limit, the system will automatically enforce the selected action.
              </p>
            </div>
            <button
              onClick={() => setShowSettings(false)}
              className="mt-6 w-full bg-primary hover:bg-blue-600 text-white font-bold py-2 rounded-lg transition-colors"
            >
              Save Configuration
            </button>
          </div>
        </div>
      )}

      {/* Timeline Modal */}
      {selectedStudentId && selectedStudent && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-surface border border-gray-700 rounded-xl max-w-2xl w-full p-6 relative max-h-[90vh] flex flex-col">
            <button onClick={() => setSelectedStudentId(null)} className="absolute top-4 right-4 text-gray-400 hover:text-white">
              <X className="w-6 h-6" />
            </button>
            <h2 className="text-2xl font-bold mb-2 flex items-center gap-2">
              <BrainCircuit className="text-purple-500" /> Student Analysis
            </h2>
            <p className="text-gray-400 mb-6">{selectedStudent.name} ({selectedStudent.rollNumber})</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 flex-1 min-h-0">
              <div className="flex flex-col min-h-0 bg-gray-900/50 rounded-lg p-4 border border-gray-700">
                <h3 className="font-bold text-primary mb-3">AI Behavioral Summary</h3>
                <div className="flex-1 overflow-y-auto">
                  {isAnalyzing ? (
                    <div className="flex items-center justify-center h-32 text-purple-400 animate-pulse gap-2">
                      <BrainCircuit className="w-6 h-6" /> Analyzing behavior...
                    </div>
                  ) : (
                    <p className="text-sm text-gray-300 leading-relaxed whitespace-pre-wrap">{aiSummary || "No summary available."}</p>
                  )}
                </div>
                <button
                  onClick={() => generateAiSummary(selectedStudent)}
                  className="mt-4 w-full bg-purple-600/80 hover:bg-purple-500 text-white font-bold py-2 rounded-lg transition-colors text-sm"
                  disabled={isAnalyzing}
                >
                  Regenerate Analysis
                </button>
              </div>

              <div className="flex flex-col min-h-0 bg-gray-900/50 rounded-lg p-4 border border-gray-700">
                <h3 className="font-bold text-warning mb-3">Timeline</h3>
                <div className="flex-1 overflow-y-auto space-y-3 pr-2">
                  {(!selectedStudent.alerts || selectedStudent.alerts.length === 0) ? (
                    <p className="text-gray-500 text-sm italic">No alerts recorded.</p>
                  ) : (
                    selectedStudent.alerts.map((log, i) => (
                      <div key={i} className="bg-gray-800 border border-gray-700 p-2 rounded text-xs">
                        <div className="flex justify-between items-start mb-1 text-gray-400">
                          <span className="font-bold text-danger">{log.type}</span>
                          <span>{new Date(log.timestamp).toLocaleTimeString()}</span>
                        </div>
                        <p className="text-gray-300">{log.message}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
