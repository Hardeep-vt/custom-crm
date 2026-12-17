import { Navigate, Route, Routes } from "react-router";

import { AuthProvider } from "./auth/AuthProvider";
import { RequireAuth } from "./components/RequireAuth";
import { AppLayout } from "./components/AppLayout";
import { DashboardPage } from "./pages/DashboardPage";
import { CompaniesPage } from "./pages/CompaniesPage";
import { CompanyDetailPage } from "./pages/CompanyDetailPage";
import { CompanyFormPage } from "./pages/CompanyFormPage";
import { ContactDetailPage } from "./pages/ContactDetailPage";
import { ContactFormPage } from "./pages/ContactFormPage";
import { ContactsPage } from "./pages/ContactsPage";
import { LoginPage } from "./pages/LoginPage";
import { PlaceholderPage } from "./pages/PlaceholderPage";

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
            <Route
              path="deals"
              element={
                <PlaceholderPage
                  title="Deals"
                  description="Track each opportunity from first conversation through close."
                />
              }
            />
            <Route
              path="pipeline"
              element={
                <PlaceholderPage
                  title="Pipeline"
                  description="See where active opportunities are moving across your sales stages."
                />
              }
            />
            <Route
              path="tasks"
              element={
                <PlaceholderPage
                  title="Tasks"
                  description="Plan follow-ups and keep the next action visible for every deal."
                />
              }
            />
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
