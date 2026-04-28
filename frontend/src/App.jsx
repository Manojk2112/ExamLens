import React from 'react';
import { BrowserRouter, Routes, Route, useNavigate } from 'react-router-dom';
import HostDashboard from './components/HostDashboard';
import StudentPortal from './components/StudentPortal';
import { Shield, Users } from 'lucide-react';

function Home() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4 relative overflow-hidden">
      {/* Decorative background elements */}
      <div className="absolute top-[-10%] left-[-10%] w-96 h-96 bg-primary opacity-20 rounded-full blur-[100px]"></div>
      <div className="absolute bottom-[-10%] right-[-10%] w-96 h-96 bg-danger opacity-20 rounded-full blur-[100px]"></div>

      <div className="glass-panel p-10 rounded-2xl max-w-2xl w-full text-center z-10 relative">
        <div className="flex justify-center mb-6">
          <div className="p-4 bg-primary/20 rounded-full">
            <Shield className="w-16 h-16 text-primary" />
          </div>
        </div>
        
        <h1 className="text-4xl font-extrabold mb-4 bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-indigo-500">
          AI-Powered Exam Monitor
        </h1>
        <p className="text-gray-400 mb-10 text-lg">
          Secure, continuous, and intelligent proctoring system for online assessments.
        </p>

        <div className="grid md:grid-cols-2 gap-6">
          <button 
            onClick={() => navigate('/host')}
            className="flex flex-col items-center p-6 bg-surface hover:bg-gray-800 border border-gray-700 rounded-xl transition-all hover:scale-105 hover:border-primary/50 group"
          >
            <Shield className="w-12 h-12 text-gray-400 group-hover:text-primary mb-4 transition-colors" />
            <span className="text-xl font-bold mb-2">Host Dashboard</span>
            <span className="text-sm text-gray-500">Create and monitor an exam session</span>
          </button>

          <button 
            onClick={() => navigate('/student')}
            className="flex flex-col items-center p-6 bg-surface hover:bg-gray-800 border border-gray-700 rounded-xl transition-all hover:scale-105 hover:border-success/50 group"
          >
            <Users className="w-12 h-12 text-gray-400 group-hover:text-success mb-4 transition-colors" />
            <span className="text-xl font-bold mb-2">Student Portal</span>
            <span className="text-sm text-gray-500">Join an active exam session</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/host" element={<HostDashboard />} />
        <Route path="/student" element={<StudentPortal />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
