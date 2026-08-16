import { Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "./components/AppLayout.jsx";
import { AuthPage } from "./components/AuthPage.jsx";
import { ErrorScreen } from "./components/ErrorScreen.jsx";
import { LoadingScreen } from "./components/LoadingScreen.jsx";
import { useAuth } from "./context/AuthContext.jsx";
import { useStudy } from "./context/StudyContext.jsx";
import { ChapterPage } from "./pages/ChapterPage.jsx";
import { DashboardPage } from "./pages/DashboardPage.jsx";
import { HomePage } from "./pages/HomePage.jsx";
import { NotFoundPage } from "./pages/NotFoundPage.jsx";
import { SavedPage } from "./pages/SavedPage.jsx";
import { StudyPage } from "./pages/StudyPage.jsx";
import { SubjectPage } from "./pages/SubjectPage.jsx";

export default function App() {
  const auth = useAuth();
  const study = useStudy();

  if (auth.status !== "authenticated") return <AuthPage auth={auth} />;
  if (study.status === "idle" || study.status === "loading") {
    return <LoadingScreen title="Loading your question bank" message="Restoring your saved progress." />;
  }
  if (study.status === "error") {
    return <ErrorScreen message={study.error} onRetry={() => window.location.reload()} />;
  }

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<HomePage />} />
        <Route path="home" element={<Navigate to="/" replace />} />
        <Route path="subject/:subject" element={<SubjectPage />} />
        <Route path="subject/:subject/chapter/:chapter" element={<ChapterPage />} />
        <Route path="study" element={<StudyPage />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="saved" element={<SavedPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
