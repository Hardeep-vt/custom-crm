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
import { CreateQuotePage } from "./pages/CreateQuotePage";
import { CustomerQuotationPage } from "./pages/CustomerQuotationPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DealDetailsPage } from "./pages/DealDetailsPage";
import { DealsPage } from "./pages/DealsPage";
import { LeadOverviewPage } from "./pages/LeadOverviewPage";
import { LoginPage } from "./pages/LoginPage";
import { PipelineBoardPage } from "./pages/PipelineBoardPage";
import { QuoteDraftPage } from "./pages/QuoteDraftPage";
import { QuoteApprovalSettingsPage } from "./pages/QuoteApprovalSettingsPage";
import { QuoteBankAccountsPage } from "./pages/QuoteBankAccountsPage";
import { QuoteCataloguePage } from "./pages/QuoteCataloguePage";
import { QuoteDocumentChargesPage } from "./pages/QuoteDocumentChargesPage";
import { QuoteDocumentSeriesPage } from "./pages/QuoteDocumentSeriesPage";
import { QuoteExtraFieldsPage } from "./pages/QuoteExtraFieldsPage";
import { QuoteImportPage } from "./pages/QuoteImportPage";
import { QuotePrintSettingsPage } from "./pages/QuotePrintSettingsPage";
import { QuotePortalSettingsPage } from "./pages/QuotePortalSettingsPage";
import { QuoteRemindersPage } from "./pages/QuoteRemindersPage";
import { QuoteSavedNotesPage } from "./pages/QuoteSavedNotesPage";
import { QuotesPage } from "./pages/QuotesPage";
import { QuotesSettingsPage, QuoteSettingPlaceholderPage } from "./pages/QuotesSettingsPage";
import { QuoteTemplateEditorPage, QuoteTemplatesPage } from "./pages/QuoteTemplatesPage";
import { QuoteTermsPage } from "./pages/QuoteTermsPage";
import { TasksPage } from "./pages/TasksPage";
import { UsersPage } from "./pages/UsersPage";

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/quotation" element={<CustomerQuotationPage />} />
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
            <Route path="team" element={<UsersPage />} />
            <Route path="deals" element={<DealsPage />} />
            <Route path="deals/:dealId" element={<DealDetailsPage />} />
            <Route path="quotes">
              <Route index element={<QuotesPage />} />
              <Route path="catalogue" element={<QuoteCataloguePage />} />
              <Route path="settings" element={<QuotesSettingsPage />} />
              <Route path="settings/print" element={<QuotePrintSettingsPage />} />
              <Route path="settings/templates" element={<QuoteTemplatesPage />} />
              <Route path="settings/templates/new" element={<QuoteTemplateEditorPage />} />
              <Route path="settings/templates/:templateId/edit" element={<QuoteTemplateEditorPage />} />
              <Route path="settings/terms" element={<QuoteTermsPage />} />
              <Route path="settings/saved-notes" element={<QuoteSavedNotesPage />} />
              <Route path="settings/document-charges" element={<QuoteDocumentChargesPage />} />
              <Route path="settings/document-series" element={<QuoteDocumentSeriesPage />} />
              <Route path="settings/approvals" element={<QuoteApprovalSettingsPage />} />
              <Route path="settings/automatic-reminders" element={<QuoteRemindersPage />} />
              <Route path="settings/bank-accounts" element={<QuoteBankAccountsPage />} />
              <Route path="settings/extra-fields" element={<QuoteExtraFieldsPage />} />
              <Route path="settings/customer-quotation-portal" element={<QuotePortalSettingsPage />} />
              <Route path="settings/import-docs" element={<QuoteImportPage />} />
              <Route path="settings/:setting" element={<QuoteSettingPlaceholderPage />} />
              <Route path="new" element={<CreateQuotePage />} />
              <Route path="drafts/:draftId" element={<QuoteDraftPage />} />
            </Route>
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
