import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { v4 as uuidv4 } from 'uuid';

const ALLOWED_ORIGIN = process.env.FRONTEND_URL || '*';

const app = express();
app.use(cors({ origin: ALLOWED_ORIGIN }));
app.use(express.json());

// Health check endpoint for Cloud Run
app.get('/health', (_req, res) => res.status(200).send('OK'));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: ALLOWED_ORIGIN,
    methods: ["GET", "POST"]
  }
});

// In-memory data store for hackathon simplicity
const sessions = {};
// sessions[sessionId] = { hostId, students: [{ socketId, name, flagged: boolean }] }

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // Invigilator creates a session
  socket.on('create-session', (callback) => {
    const sessionId = Math.floor(100000 + Math.random() * 900000).toString(); // 6-digit code
    sessions[sessionId] = {
      hostId: socket.id,
      students: []
    };
    socket.join(sessionId);
    callback({ sessionId });
    console.log(`Session ${sessionId} created by ${socket.id}`);
  });

  // Student joins or rejoins a session
  socket.on('join-session', ({ sessionId, studentName, rollNumber }, callback) => {
    if (!sessions[sessionId]) {
      return callback({ error: 'Session not found' });
    }
    
    // Check if rejoining
    const existingStudentIndex = sessions[sessionId].students.findIndex(s => s.rollNumber === rollNumber);
    if (existingStudentIndex !== -1) {
      // Update socketId for existing student
      const oldStudentId = sessions[sessionId].students[existingStudentIndex].socketId;
      sessions[sessionId].students[existingStudentIndex].socketId = socket.id;
      socket.join(sessionId);
      
      io.to(sessions[sessionId].hostId).emit('student-rejoined', {
        ...sessions[sessionId].students[existingStudentIndex],
        oldStudentId
      });
      callback({ success: true, hostId: sessions[sessionId].hostId, sessionId, isRejoin: true });
      console.log(`${studentName} (${rollNumber || 'Unknown'}) rejoined session ${sessionId}`);
    } else {
      const student = { socketId: socket.id, name: studentName, rollNumber: rollNumber || 'Unknown', flagged: false };
      sessions[sessionId].students.push(student);
      socket.join(sessionId);
      
      // Notify host
      io.to(sessions[sessionId].hostId).emit('student-joined', student);
      callback({ success: true, hostId: sessions[sessionId].hostId, sessionId, isRejoin: false });
      console.log(`${studentName} (${rollNumber || 'Unknown'}) joined session ${sessionId}`);
    }
  });

  // WebRTC Signaling: relaying ICE candidates and descriptions
  socket.on('signal', ({ targetId, signalData }) => {
    io.to(targetId).emit('signal', { senderId: socket.id, signalData });
  });

  // Anomaly detected (AI / behavioral)
  socket.on('anomaly-detected', ({ sessionId, type, message, screenshot }) => {
    const session = sessions[sessionId];
    if (session) {
      // Flag the student
      const student = session.students.find(s => s.socketId === socket.id);
      if (student) {
        student.flagged = true;
      }
      // Send alert to host
      io.to(session.hostId).emit('alert', {
        studentId: socket.id,
        studentName: student ? student.name : 'Unknown',
        rollNumber: student ? student.rollNumber : 'Unknown',
        type,
        message,
        screenshot, // Forward screenshot evidence
        timestamp: new Date().toISOString()
      });
      console.log(`Anomaly in session ${sessionId} for ${socket.id}: ${message}`);
    }
  });

  // Host enforcing strict action (Lock Screen or Auto-Submit)
  socket.on('enforce-action', ({ sessionId, studentId, action }) => {
    const session = sessions[sessionId];
    if (session && session.hostId === socket.id) {
      io.to(studentId).emit('enforce-action', { action });
      console.log(`Host enforced ${action} on student ${studentId}`);
    }
  });

  // Student network status updates
  socket.on('network-status', ({ sessionId, status }) => {
    const session = sessions[sessionId];
    if (session) {
      const student = session.students.find(s => s.socketId === socket.id);
      io.to(session.hostId).emit('alert', {
        studentId: socket.id,
        studentName: student ? student.name : 'Unknown',
        rollNumber: student ? student.rollNumber : 'Unknown',
        type: 'Network Event',
        message: `Student network status changed to: ${status}`,
        timestamp: new Date().toISOString()
      });
    }
  });

  // Dedicated exam violation events (Escape, fullscreen exit, tab switch, window blur)
  socket.on('exam_violation', ({ sessionId, studentName, type, reason, timestamp }) => {
    const session = sessions[sessionId];
    if (session) {
      const student = session.students.find(s => s.socketId === socket.id);
      // Flag the student just like anomaly-detected does
      if (student) student.flagged = true;
      io.to(session.hostId).emit('alert', {
        studentId: socket.id,
        studentName,
        rollNumber: student ? student.rollNumber : 'Unknown',
        type,
        message: reason,
        screenshot: null,
        timestamp,
      });
      console.log(`[exam_violation] ${studentName} | ${type} | ${reason}`);
    }
  });

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    // Cleanup: find if host disconnected or student disconnected
    for (const [sessionId, session] of Object.entries(sessions)) {
      if (session.hostId === socket.id) {
        // Host left, end session
        socket.to(sessionId).emit('session-ended');
        delete sessions[sessionId];
      } else {
        // Check if a student left
        const index = session.students.findIndex(s => s.socketId === socket.id);
        if (index !== -1) {
          const student = session.students.splice(index, 1)[0];
          io.to(session.hostId).emit('student-left', { studentId: socket.id });
        }
      }
    }
  });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`Backend server running on port ${PORT}`);
});
