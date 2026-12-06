import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom';
import { useAdmin } from './contexts/AdminContext';
import LoadingScreen from './components/LoadingScreen';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const StudentForm = lazy(() => import('./pages/StudentForm'));
const StudentDetail = lazy(() => import('./pages/StudentDetail'));
const BulkImport = lazy(() => import('./pages/BulkImport'));
const AdminStudentManager = lazy(() => import('./pages/AdminStudentManager'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const StudentSelfUpdate = lazy(() => import('./pages/StudentSelfUpdate'));
const SmartSkillAnalyzer = lazy(() => import('./components/SmartSkillAnalyzer'));

function AdminRoute({ children }) {
  const { isAdmin } = useAdmin();
  if (isAdmin === null) return <LoadingScreen />;
  return isAdmin ? children : <Navigate to="/admin" replace />;
}

function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/student/:id" element={<StudentDetail />} />
          <Route path="/add-student" element={<AdminRoute><StudentForm /></AdminRoute>} />
          <Route path="/bulk-import" element={<AdminRoute><BulkImport /></AdminRoute>} />
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/admin/students" element={<AdminRoute><AdminStudentManager /></AdminRoute>} />
          <Route path="/update-profile" element={<StudentSelfUpdate />} />
          <Route path="/students/:id/skill-analysis" element={<SmartSkillAnalyzer />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
