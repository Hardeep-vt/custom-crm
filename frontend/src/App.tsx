import { Navigate, Route, Routes } from "react-router";

import { AuthProvider } from "./auth/AuthProvider";
import { AppLayout } from "./components/AppLayout";
import { RequireAuth } from "./components/RequireAuth";
import { CompaniesPage } from "./pages/CompaniesPage";
import { CompanyDetailPage } from "./pages/CompanyDetailPage";
import { CompanyFormPage } from "./pages/CompanyFormPage";
import { ContactDetailPage } from "./pages/ContactDetailPage";
import { ContactFormPage } from "./pages/ContactFormPage";
import { ContactsPage } from "./pages/ContactsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DealDetailsPage } from "./pages/DealDetailsPage";
import { DealsPage } from "./pages/DealsPage";
import { LeadOverviewPage } from "./pages/LeadOverviewPage";
import { LoginPage } from "./pages/LoginPage";
import { PipelineBoardPage } from "./pages/PipelineBoardPage";
import { TasksPage } from "./pages/TasksPage";

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAuth />}>
          <Route path="/" element={<AppLayout />}>
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="companies">
              <Route index element={<CompaniesPage />} />
              <Route path="new" element={<CompanyFormPage />} />
              <Route path=":companyId" element={<CompanyDetailPage />} />
              <Route path=":companyId/edit" element={<CompanyFormPage />} />
            </Route>
            <Route path="contacts" element={<ContactsPage />} />
            <Route path="contacts/new" element={<ContactFormPage />} />
            <Route path="contacts/:contactId" element={<ContactDetailPage />} />
            <Route path="contacts/:contactId/edit" element={<ContactFormPage />} />
            <Route path="deals" element={<DealsPage />} />
            <Route path="deals/:dealId" element={<DealDetailsPage />} />
            <Route path="pipeline" element={<PipelineBoardPage />} />
            <Route path="tasks" element={<TasksPage />} />
            <Route path="lead-overview" element={<LeadOverviewPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
