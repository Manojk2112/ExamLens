import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import Peer from 'simple-peer';
import { MonitorUp, AlertCircle, CheckCircle2, Lock, WifiOff, ShieldAlert } from 'lucide-react';

const SERVER_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:5000';

const DUMMY_QUESTIONS = [
  {
    id: 1,
    question: "What is the capital of France?",
    options: ["Berlin", "Madrid", "Paris", "Rome"],
    answer: "Paris"
  },
  {
    id: 2,
    question: "Which programming language is known as the language of the web?",
    options: ["Python", "Java", "C++", "JavaScript"],
    answer: "JavaScript"
  },
  {
    id: 3,
    question: "What does HTML stand for?",
    options: ["Hyper Text Markup Language", "High Text Machine Language", "Hyper Tabular Markup Language", "None of these"],
    answer: "Hyper Text Markup Language"
  }
];

export default function StudentPortal() {
  const [socket, setSocket] = useState(null);
  const [sessionId, setSessionId] = useState('');
  const [studentName, setStudentName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [joined, setJoined] = useState(false);
  const [screenShared, setScreenShared] = useState(false);
  const [step, setStep] = useState('login'); // 'login' | 'warning' | 'exam'
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [streamReady, setStreamReady] = useState(false);
  const [error, setError] = useState('');
  
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [isSubmitted, setIsSubmitted] = useState(false);
  
  const [warningMessage, setWarningMessage] = useState('');
  const [isLocked, setIsLocked] = useState(false);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [showPresenceCheck, setShowPresenceCheck] = useState(false);
  const [isFullscreenExited, setIsFullscreenExited] = useState(false);
  const [fullscreenExitCount, setFullscreenExitCount] = useState(0);

  const streamRef = useRef(null);
  const peerRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);

  useEffect(() => {
    const newSocket = io(SERVER_URL);
    setSocket(newSocket);
    
    const savedSession = localStorage.getItem('studentSession');
    if (savedSession) {
      const parsed = JSON.parse(savedSession);
      setSessionId(parsed.sessionId);
      setStudentName(parsed.studentName);
      setRollNumber(parsed.rollNumber);
    }

    // Set title to clearly indicate an exam to browser extensions
    document.title = "Exam Session Active - Proctoring Enabled";

    const handleOnline = () => {
      setIsOffline(false);
      if (newSocket) {
        newSocket.emit('network-status', { sessionId, status: 'Online' });
      }
    };
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      newSocket.disconnect();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (Object.keys(answers).length > 0) {
      localStorage.setItem('exam_answers', JSON.stringify(answers));
    }
  }, [answers]);

  // Set system-level flag for external AI tools
  useEffect(() => {
    if (step === 'exam' && joined && screenShared && !isSubmitted) {
      window.isProctoredExam = true;
    } else {
      window.isProctoredExam = false;
    }
    return () => {
      window.isProctoredExam = false;
    };
  }, [step, joined, screenShared, isSubmitted]);

  useEffect(() => {
    if (joined && !isSubmitted && !isLocked && !isOffline) {
      const interval = setInterval(() => {
        setShowPresenceCheck(true);
        
        setTimeout(() => {
          setShowPresenceCheck(prev => {
            if (prev && socket) {
              captureScreenshot().then(screenshot => {
                socket.emit('anomaly-detected', { 
                  sessionId, type: 'Inactivity', message: 'Student failed random presence check.', screenshot 
                });
              });
              return false;
            }
            return prev;
          });
        }, 15000); // 15 seconds to respond
      }, 3 * 60 * 1000); // 3 minutes
      
      return () => clearInterval(interval);
    }
  }, [joined, isSubmitted, isLocked, isOffline, socket, sessionId]);

  const handleJoin = async (e) => {
    e.preventDefault();
    setError('');
    
    if (!sessionId || !studentName || !rollNumber) {
      setError('Please fill in all fields');
      return;
    }

    // Move to warning step
    setStep('warning');
  };

  const handleShareScreen = async () => {
    setError('');
    try {
      // 1. Force Screen Share FIRST (to prevent exiting fullscreen via system prompt)
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'monitor' },
        audio: false
      });
      
      streamRef.current = stream;
      setScreenShared(true);
      setStreamReady(true);

      // Start Background Recording
      try {
        const mediaRecorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
        mediaRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) {
            recordedChunksRef.current.push(event.data);
          }
        };
        mediaRecorder.onstop = () => {
          const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
          console.log("Recording saved locally. Size:", blob.size);
        };
        mediaRecorder.start(5000);
        mediaRecorderRef.current = mediaRecorder;
      } catch (err) {
        console.warn("MediaRecorder initialization failed:", err);
      }

      stream.getVideoTracks()[0].onended = async () => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
        if (socket) {
          const screenshot = await captureScreenshot();
          socket.emit('anomaly-detected', { 
            sessionId, type: 'Stream Stopped', message: 'Student stopped sharing screen.', screenshot
          });
        }
        setScreenShared(false);
        setStreamReady(false);
      };
    } catch (err) {
      console.error(err);
      setError('Screen sharing permission is required to proceed.');
    }
  };

  const handleStartExam = async () => {
    setError('');

    try {
      // 2. Force Fullscreen IMMEDIATELY on the second click
      try {
        await document.documentElement.requestFullscreen();
      } catch (fullscreenError) {
        console.warn("Fullscreen request failed.", fullscreenError);
        setError("Your browser blocked full-screen mode. Please click the button again.");
        return;
      }

      // 3. Join Session
      socket.emit('join-session', { sessionId, studentName, rollNumber }, async (response) => {
        if (response.error) {
          setError(response.error);
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(e => console.log(e));
          }
          setStep('login');
          return;
        }

        setJoined(true);
        setStep('exam');
        localStorage.setItem('studentSession', JSON.stringify({ sessionId, studentName, rollNumber }));
        const savedAnswers = localStorage.getItem('exam_answers');
        if (savedAnswers) setAnswers(JSON.parse(savedAnswers));
        
        // Setup WebRTC Peer
        const peer = new Peer({
          initiator: true,
          trickle: true,
          stream: streamRef.current,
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
          socket.emit('signal', { targetId: response.hostId, signalData: signal });
        });

        peer.on('error', (err) => {
          console.warn('Student peer error:', err.message);
        });

        socket.on('signal', ({ signalData }) => {
          try {
            peer.signal(signalData);
          } catch (err) {
            console.warn('Signal failed:', err.message);
          }
        });

        socket.on('enforce-action', ({ action }) => {
          if (action === 'Auto-Submit') {
            setIsSubmitted(true);
          } else if (action === 'Lock Screen') {
            setIsLocked(true);
          } else if (action === 'Unlock Screen') {
            setIsLocked(false);
          }
        });

        peerRef.current = peer;

        // Setup AI / Behavioral Monitoring
        // NOTE: use the `sessionId` state variable — response does NOT include sessionId
        setupMonitoring(sessionId);
      });

    } catch (err) {
      console.error(err);
      setError('Failed to start exam. Please try again.');
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(e => console.log(e));
      }
    }
  };

  const captureScreenshot = () => {
    return new Promise((resolve) => {
      const stream = streamRef.current;
      if (!stream) return resolve(null);
      
      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) return resolve(null);

      const video = document.createElement('video');
      video.srcObject = new MediaStream([videoTrack]);
      video.muted = true;
      video.play().then(() => {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.5); // compress
        video.pause();
        video.srcObject = null;
        resolve(dataUrl);
      }).catch(() => resolve(null));
    });
  };

  const setupMonitoring = (currentSessionId) => {
    // ── Dedicated exam_violation emitter ──────────────────────────────────
    const emitViolation = (type, reason) => {
      socket.emit('exam_violation', {
        sessionId: currentSessionId,
        studentName,
        type,        // e.g. 'ESCAPE_KEY' | 'FULLSCREEN_EXIT' | 'TAB_SWITCH' | 'WINDOW_BLUR'
        reason,      // human-readable description
        timestamp: new Date().toISOString(),
      });
    };

    // Central anomaly emitter — type-aware student popup messages
    const triggerAnomaly = async (type, message, popupMsg) => {
      const screenshot = await captureScreenshot();
      socket.emit('anomaly-detected', {
        sessionId: currentSessionId,
        type,
        message,
        screenshot
      });
      setWarningMessage(popupMsg || "⚠️ You are not allowed to exit the exam screen");
      setTimeout(() => setWarningMessage(''), 5000);
    };

    // Debounce guard: prevents blur + visibilitychange from double-firing
    let lastFocusAlertTime = 0;
    const FOCUS_DEBOUNCE_MS = 2000;
    const canFireFocusAlert = () => {
      const now = Date.now();
      if (now - lastFocusAlertTime < FOCUS_DEBOUNCE_MS) return false;
      lastFocusAlertTime = now;
      return true;
    };

    // 1. Tab Switch / Minimize (TAB_HIDDEN)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && canFireFocusAlert()) {
        emitViolation('TAB_SWITCH', 'Student switched tabs or minimized the browser.');
        triggerAnomaly(
          'TAB_HIDDEN',
          'Student switched tabs or minimized the browser.',
          '⚠️ You switched tabs. Return to the exam immediately.'
        );
      }
    });

    // 2. Window Blur / Alt+Tab (WINDOW_BLUR)
    window.addEventListener('blur', () => {
      // Skip if the page itself is hidden (visibilitychange will handle it)
      if (document.hidden) return;
      if (!canFireFocusAlert()) return;
      emitViolation('WINDOW_BLUR', 'Student switched window or left exam tab (Alt+Tab / window switch detected).');
      triggerAnomaly(
        'WINDOW_BLUR',
        'Student switched window or left exam tab (Alt+Tab / window switch detected).',
        '⚠️ Window switch detected. You are not allowed to leave the exam screen.'
      );
    });

    window.addEventListener('focus', () => {
      // When focus returns, clear any warning lingering from the blur event
      setWarningMessage('');
    });

    // 3. Fullscreen exit detection — blocking overlay + high-risk escalation
    const handleFullscreenChange = () => {
      const isInFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement);
      if (!isInFullscreen) {
        setIsFullscreenExited(true);
        setFullscreenExitCount(prev => {
          const newCount = prev + 1;
          const priority = newCount >= 3 ? ' [HIGH-RISK MALPRACTICE]' : '';
          emitViolation('FULLSCREEN_EXIT', `Student exited fullscreen mode (exit #${newCount})${priority}`);
          triggerAnomaly('Exited Fullscreen', `Student exited fullscreen mode (exit #${newCount})${priority}`);
          return newCount;
        });
      } else {
        setIsFullscreenExited(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);

    // 4. Inactivity Detection & Escape Key
    let inactivityTimer;
    const resetInactivityTimer = () => {
      clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => {
        triggerAnomaly('Inactivity Detected', 'Student has been inactive for 30 seconds.');
      }, 30000); // 30 seconds
    };

    window.addEventListener('mousemove', resetInactivityTimer);

    // Escape key — attached to DOCUMENT (captures before browser processes fullscreen exit)
    // e.preventDefault() suppresses Chrome/Firefox's built-in ESC → exit fullscreen
    const handleKeyDown = (e) => {
      resetInactivityTimer();
      if (e.key === 'Escape') {
        e.preventDefault(); // Block browser's own ESC handling
        console.log('[PROCTOR] ESC key detected — emitting exam_violation');
        emitViolation('ESCAPE_KEY', 'Student pressed the Escape key during the exam.');
        triggerAnomaly(
          'ESCAPE_KEY',
          'Student pressed the Escape key during the exam.',
          '⚠️ Escape key detected. Exiting the exam is not allowed.'
        );
      }
    };
    document.addEventListener('keydown', handleKeyDown, true); // capture phase = true
    window.addEventListener('scroll', resetInactivityTimer);
    resetInactivityTimer();

    // 5. DOM Heuristics for Overlay / Pop-up Detection
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.addedNodes.length) {
          mutation.addedNodes.forEach(node => {
            if (node.nodeType === Node.ELEMENT_NODE) {
              const style = window.getComputedStyle(node);
              if ((style.position === 'fixed' || style.position === 'absolute') && parseInt(style.zIndex || '0') > 100) {
                // Ignore our own popups by checking class or content
                if (!node.classList.contains('z-50') && !(node.textContent || '').includes('⚠️')) {
                  triggerAnomaly('Overlay Detected', 'Suspected overlay/answer popup detected on screen.');
                }
              }
            }
          });
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // 6. Visual Anomaly Detection (Frame Comparison & Behavioral Correlation)
    let lastImageData = null;
    let anomalyBurstCount = 0;
    let lastAnomalyTime = 0;
    const canvas = document.createElement('canvas');
    // willReadFrequently optimizes getImageData calls
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    
    const checkFrame = () => {
      const stream = streamRef.current;
      if (!stream) return;
      const track = stream.getVideoTracks()[0];
      if (!track || track.readyState === 'ended') return;

      if (!video.srcObject) {
        video.srcObject = new MediaStream([track]);
        video.play().catch(() => {});
      }

      if (video.videoWidth > 0 && video.videoHeight > 0) {
        // Lightweight analysis: Downscale massively (100px width)
        canvas.width = 100; 
        canvas.height = Math.floor(100 * (video.videoHeight / video.videoWidth));
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        
        try {
          const currentImageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          if (lastImageData) {
            let diffCount = 0;
            const threshold = 60; // RGB difference threshold
            const totalPixels = currentImageData.data.length / 4;
            
            for (let i = 0; i < currentImageData.data.length; i += 4) {
              const rDiff = Math.abs(currentImageData.data[i] - lastImageData.data[i]);
              const gDiff = Math.abs(currentImageData.data[i+1] - lastImageData.data[i+1]);
              const bDiff = Math.abs(currentImageData.data[i+2] - lastImageData.data[i+2]);
              if (rDiff > threshold || gDiff > threshold || bDiff > threshold) {
                diffCount++;
              }
            }
            
            // Trigger if more than 20% of pixels changed drastically
            if (diffCount / totalPixels > 0.20) {
              const now = Date.now();
              // Behavioral correlation: track repeated rapid bursts
              if (now - lastAnomalyTime < 10000) {
                anomalyBurstCount++;
              } else {
                anomalyBurstCount = 1;
              }
              lastAnomalyTime = now;
              
              const behaviorNote = anomalyBurstCount > 2 ? ' (Repeated short-lived pop-ups detected)' : '';
              triggerAnomaly('Overlay Detected', `unusual on-screen activity detected${behaviorNote}`);
              
              lastImageData = currentImageData; 
              return;
            }
          }
          lastImageData = currentImageData;
        } catch (err) {
          // Ignore cross-origin or canvas read errors
        }
      }
    };
    
    // Run detection at lightweight intervals (every 1.5 seconds)
    setInterval(checkFrame, 1500);
  };

  if (step === 'warning') {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="glass-panel p-8 rounded-2xl max-w-2xl w-full relative overflow-hidden border border-danger/30">
          <div className="absolute top-0 right-0 w-32 h-32 bg-danger/10 rounded-bl-full"></div>
          
          <div className="flex items-center gap-3 mb-6">
            <ShieldAlert className="text-danger w-10 h-10" />
            <h2 className="text-3xl font-bold text-danger">Strictly Proctored Exam</h2>
          </div>

          <div className="bg-gray-900/50 p-6 rounded-xl border border-gray-700 mb-6 text-gray-300 space-y-4">
            <p className="font-bold text-lg text-danger">You must remain in full-screen mode throughout the exam. Exiting will be flagged.</p>
            <p className="font-semibold text-white">⚠️ Warning: By proceeding, you agree to a monitored exam environment.</p>
            <ul className="list-disc pl-5 space-y-2">
              <li>All activities on your screen are continuously monitored and recorded.</li>
              <li>Any suspicious behavior, tab switching, or exiting full-screen will be immediately detected and flagged.</li>
              <li>You must grant permission to share your <b>Entire Screen</b>.</li>
              <li>The exam will automatically enter Full-Screen mode. Do not attempt to exit it.</li>
            </ul>
          </div>

          {error && (
            <div className="bg-danger/20 border border-danger text-danger text-sm p-3 rounded-lg mb-6 flex items-start gap-2">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <p>{error}</p>
            </div>
          )}

          <div className="flex items-center gap-3 mb-8">
            <input 
              type="checkbox" 
              id="acceptTerms" 
              className="w-5 h-5 text-danger bg-gray-900 border-gray-700 rounded focus:ring-danger focus:ring-offset-gray-900 cursor-pointer"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
            />
            <label htmlFor="acceptTerms" className="text-gray-300 cursor-pointer select-none">
              I understand the rules and accept the terms and conditions.
            </label>
          </div>

          <div className="flex gap-4">
            <button 
              onClick={() => setStep('login')}
              className="flex-1 bg-gray-800 hover:bg-gray-700 text-white font-bold py-3 rounded-lg transition-colors"
            >
              Cancel
            </button>
            {!streamReady ? (
              <button 
                onClick={handleShareScreen}
                disabled={!acceptedTerms}
                className="flex-1 bg-primary hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3 rounded-lg transition-colors flex justify-center items-center gap-2"
              >
                1. Share Screen
              </button>
            ) : (
              <button 
                onClick={handleStartExam}
                className="flex-1 bg-danger hover:bg-red-600 text-white font-bold py-3 rounded-lg transition-colors flex justify-center items-center gap-2 animate-pulse"
              >
                2. Enter Full-Screen & Start
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (step === 'exam' && joined && screenShared) {
    if (isSubmitted) {
      return (
        <div className="min-h-screen bg-background flex items-center justify-center p-4">
          <div className="glass-panel p-8 rounded-2xl max-w-md w-full text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 bg-success/20 rounded-full mb-6">
              <CheckCircle2 className="text-success w-8 h-8" />
            </div>
            <h2 className="text-2xl font-bold mb-2">Exam Completed</h2>
            <p className="text-gray-400 mb-6">
              Your answers have been submitted successfully. You can now close this window.
            </p>
          </div>
        </div>
      );
    }

    if (isLocked) {
      return (
        <div className="min-h-screen bg-background flex items-center justify-center p-4">
          <div className="glass-panel p-8 rounded-2xl max-w-md w-full text-center border-2 border-danger">
            <div className="inline-flex items-center justify-center w-16 h-16 bg-danger/20 rounded-full mb-6">
              <Lock className="text-danger w-8 h-8" />
            </div>
            <h2 className="text-2xl font-bold mb-2 text-danger">Exam Locked</h2>
            <p className="text-gray-400 mb-6">
              Your exam has been locked by the invigilator due to suspicious activity. Please wait for the host to review and unlock.
            </p>
          </div>
        </div>
      );
    }

    if (isOffline) {
      return (
        <div className="min-h-screen bg-background flex items-center justify-center p-4 z-50 fixed inset-0">
          <div className="glass-panel p-8 rounded-2xl max-w-md w-full text-center border-2 border-warning">
            <div className="inline-flex items-center justify-center w-16 h-16 bg-warning/20 rounded-full mb-6 animate-pulse">
              <WifiOff className="text-warning w-8 h-8" />
            </div>
            <h2 className="text-2xl font-bold mb-2 text-warning">Connection Lost</h2>
            <p className="text-gray-400 mb-6">
              Your internet connection has dropped. The exam is paused. Please reconnect to continue.
            </p>
          </div>
        </div>
      );
    }

    const question = DUMMY_QUESTIONS[currentQuestionIndex];

    return (
      <div 
        className="min-h-screen bg-background flex flex-col p-6 pt-24 relative select-none"
        onContextMenu={(e) => e.preventDefault()}
        onCopy={(e) => e.preventDefault()}
        onPaste={(e) => e.preventDefault()}
        onCut={(e) => e.preventDefault()}
      >
        {/* AI Restriction Banner */}
        <div className="fixed top-0 left-0 w-full bg-danger text-white py-3 px-6 z-[60] flex items-center justify-center shadow-[0_4px_20px_rgba(239,68,68,0.3)] border-b border-red-800">
          <ShieldAlert className="w-6 h-6 mr-3" />
          <span className="font-bold text-lg tracking-wide uppercase">
            ⚠️ AI usage is strictly prohibited during this exam session.
          </span>
        </div>

        {/* Fullscreen Exit Blocking Overlay */}
        {isFullscreenExited && (
          <div className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-sm flex items-center justify-center">
            <div className="text-center max-w-md w-full mx-4 p-10 rounded-3xl border-2 border-danger bg-gray-950 shadow-[0_0_60px_rgba(239,68,68,0.4)]">
              <div className="inline-flex items-center justify-center w-24 h-24 rounded-full bg-danger/20 mb-6 animate-pulse">
                <ShieldAlert className="w-14 h-14 text-danger" />
              </div>
              <h2 className="text-3xl font-extrabold text-danger mb-3 uppercase tracking-wide">Fullscreen Exited!</h2>
              <p className="text-xl font-bold text-white mb-2">⚠️ You exited full screen.</p>
              <p className="text-gray-300 mb-2">This is not allowed during the exam.</p>
              {fullscreenExitCount >= 3 && (
                <div className="bg-red-900/50 border border-danger rounded-xl px-4 py-3 mb-4">
                  <p className="text-danger font-bold text-sm">🚨 HIGH-RISK: You have exited fullscreen {fullscreenExitCount} times. This has been escalated to the invigilator as a malpractice event.</p>
                </div>
              )}
              <p className="text-sm text-gray-500 mb-8">Exit #{fullscreenExitCount} has been logged and reported.</p>
              <button
                onClick={() => document.documentElement.requestFullscreen().catch(() => {})}
                className="w-full py-4 text-xl font-extrabold bg-danger hover:bg-red-600 text-white rounded-2xl transition-all shadow-lg hover:shadow-danger/50 uppercase tracking-widest"
              >
                🔒 Re-enter Exam Mode
              </button>
            </div>
          </div>
        )}

        {warningMessage && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 bg-danger text-white px-6 py-3 rounded-xl shadow-2xl flex items-center gap-3">
            <ShieldAlert className="w-6 h-6" />
            <span className="font-bold text-lg">{warningMessage}</span>
          </div>
        )}

        {showPresenceCheck && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center">
            <div className="glass-panel p-8 rounded-2xl text-center max-w-sm border border-primary animate-in zoom-in-95">
              <h3 className="text-2xl font-bold mb-4">Confirm Presence</h3>
              <p className="text-gray-400 mb-6">Please click the button below to confirm you are still active.</p>
              <button 
                onClick={() => setShowPresenceCheck(false)}
                className="w-full bg-primary hover:bg-blue-600 text-white font-bold py-3 rounded-lg transition-colors"
              >
                I am here
              </button>
            </div>
          </div>
        )}

        <header className="flex justify-between items-center mb-8 glass-panel p-4 rounded-xl border border-primary/30 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-1 h-full bg-primary"></div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <ShieldAlert className="text-primary w-5 h-5" />
              <span className="text-primary font-bold text-sm tracking-widest uppercase">Proctored Exam</span>
            </div>
            <h1 className="text-xl font-bold flex items-center gap-3">
              <MonitorUp className="text-gray-400 w-6 h-6" />
              Session: {sessionId}
            </h1>
          </div>
          <div className="text-danger flex flex-col items-end gap-1">
            <div className="flex items-center gap-2 animate-pulse">
              <AlertCircle className="w-5 h-5" />
              <span className="font-bold">Recording Active</span>
            </div>
            <span className="text-xs text-gray-400">Audio, Video & Screen monitored</span>
          </div>
        </header>

        <div className="flex-1 flex justify-center items-start pt-10">
          <div className="glass-panel p-8 rounded-2xl max-w-3xl w-full">
            <div className="flex justify-between items-center mb-6">
              <span className="text-sm text-gray-400">Question {currentQuestionIndex + 1} of {DUMMY_QUESTIONS.length}</span>
            </div>
            <h2 className="text-2xl font-bold mb-8">{question.question}</h2>
            
            <div className="space-y-4">
              {question.options.map((option, idx) => (
                <label 
                  key={idx} 
                  className={`flex items-center p-4 rounded-xl border cursor-pointer transition-colors ${
                    answers[question.id] === option 
                      ? 'border-primary bg-primary/10' 
                      : 'border-gray-700 bg-gray-800/50 hover:bg-gray-800'
                  }`}
                >
                  <input 
                    type="radio" 
                    name={`question-${question.id}`} 
                    value={option}
                    checked={answers[question.id] === option}
                    onChange={() => setAnswers({...answers, [question.id]: option})}
                    className="w-5 h-5 text-primary border-gray-600 focus:ring-primary focus:ring-offset-gray-900 bg-gray-700"
                  />
                  <span className="ml-3 text-lg">{option}</span>
                </label>
              ))}
            </div>

            <div className="mt-10 flex justify-between">
              <button 
                onClick={() => setCurrentQuestionIndex(prev => Math.max(0, prev - 1))}
                disabled={currentQuestionIndex === 0}
                className="px-6 py-2 rounded-lg font-semibold bg-gray-800 hover:bg-gray-700 disabled:opacity-50 transition-colors"
              >
                Previous
              </button>
              
              {currentQuestionIndex === DUMMY_QUESTIONS.length - 1 ? (
                <button 
                  onClick={() => setIsSubmitted(true)}
                  className="px-6 py-2 rounded-lg font-semibold bg-success hover:bg-green-600 text-white transition-colors"
                >
                  Submit Exam
                </button>
              ) : (
                <button 
                  onClick={() => setCurrentQuestionIndex(prev => Math.min(DUMMY_QUESTIONS.length - 1, prev + 1))}
                  className="px-6 py-2 rounded-lg font-semibold bg-primary hover:bg-blue-600 text-white transition-colors"
                >
                  Next
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="glass-panel p-8 rounded-2xl max-w-md w-full relative overflow-hidden">
        {/* Decor */}
        <div className="absolute top-0 right-0 w-32 h-32 bg-primary/10 rounded-bl-full"></div>
        
        <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">
          <MonitorUp className="text-primary" />
          Join Exam Session
        </h2>

        {error && (
          <div className="bg-danger/20 border border-danger text-danger text-sm p-3 rounded-lg mb-4 flex items-start gap-2">
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
            <p>{error}</p>
          </div>
        )}

        <form onSubmit={handleJoin} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Full Name</label>
            <input 
              type="text" 
              required
              value={studentName}
              onChange={e => setStudentName(e.target.value)}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors"
              placeholder="John Doe"
            />
          </div>
          
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Roll Number</label>
            <input 
              type="text" 
              required
              value={rollNumber}
              onChange={e => setRollNumber(e.target.value)}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors uppercase"
              placeholder="PC-47"
            />
          </div>
          
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Session Code</label>
            <input 
              type="text" 
              required
              value={sessionId}
              onChange={e => setSessionId(e.target.value)}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white font-mono text-lg tracking-widest focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors uppercase"
              placeholder="123456"
              maxLength={6}
            />
          </div>

          <div className="pt-4">
            <button 
              type="submit"
              className="w-full bg-primary hover:bg-blue-600 text-white font-bold py-3 rounded-lg transition-colors"
            >
              Continue
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
