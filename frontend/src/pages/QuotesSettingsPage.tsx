import {
  ArrowLeft,
  Bell,
  ClipboardList,
  CreditCard,
  FileInput,
  Files,
  FileText,
  Globe,
  Hash,
  Landmark,
  Printer,
  Receipt,
  ShieldCheck,
  StickyNote,
} from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useParams } from "react-router";

const settings = [
  {
    slug: "print",
    title: "Print settings",
    description: "Customize the logo, page layout, header, and footer of your quotes.",
    Icon: Printer,
  },
  {
    slug: "templates",
    title: "Quote templates",
    description: "Create reusable templates for different types of quotes.",
    Icon: Files,
  },
  {
    slug: "terms",
    title: "Terms & conditions",
    description: "Keep standard payment, delivery, and cancellation terms ready to use.",
    Icon: FileText,
  },
  {
    slug: "saved-notes",
    title: "Saved notes",
    description: "Save notes you regularly include in your quotes.",
    Icon: StickyNote,
  },
  {
    slug: "document-charges",
    title: "Document charges",
    description: "Set up shipping, handling, discounts, and other adjustments.",
    Icon: Receipt,
  },
  {
    slug: "automatic-reminders",
    title: "Automatic reminders",
    description: "Set reminders for quote expiry and pending customer replies.",
    Icon: Bell,
  },
  {
    slug: "bank-accounts",
    title: "Bank accounts",
    description: "Choose which bank account details to include on a quote.",
    Icon: Landmark,
  },
  {
    slug: "extra-fields",
    title: "Extra fields",
    description: "Add fields for information such as a project or purchase order reference.",
    Icon: ClipboardList,
  },
  {
    slug: "document-series",
    title: "Document series",
    description: "Set the numbering format for new quotes.",
    Icon: Hash,
  },
  {
    slug: "approvals",
    title: "Quote approvals",
    description: "Set the approval policy and review pending quotations.",
    Icon: ShieldCheck,
  },
  {
    slug: "customer-quotation-portal",
    title: "Customer quotation portal",
    description: "Control how customers access and respond to shared quotes.",
    Icon: Globe,
  },
  {
    slug: "payment-integration",
    title: "Payment integration",
    description: "Set up payment links for your customers.",
    Icon: CreditCard,
  },
  {
    slug: "import-docs",
    title: "Import Docs",
    description: "Bring existing quotation documents into the CRM.",
    Icon: FileInput,
  },
];

const headingClass = "text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]";

export function QuotesSettingsPage() {
  const [showDescriptions, setShowDescriptions] = useState(true);

  return (
    <div className="space-y-5">
      <Link
        to="/quotes"
        className="inline-flex items-center gap-2 text-sm font-medium text-emerald-800 hover:underline"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to Quotes
      </Link>
      <header className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <h1 className={headingClass}>Quote settings</h1>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/quotes/new"
            className="inline-flex min-h-9 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Create quote
          </Link>
          <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700">
            <span>Show descriptions</span>
            <input
              type="checkbox"
              role="switch"
              className="peer sr-only"
              checked={showDescriptions}
              onChange={(event) => setShowDescriptions(event.target.checked)}
            />
            <span
              aria-hidden="true"
              className="relative h-5 w-9 rounded-full bg-slate-400 transition-colors after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-emerald-700 peer-checked:after:translate-x-4 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-emerald-700"
            />
          </label>
        </div>
      </header>

      <ul className="grid auto-rows-fr grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {settings.map((setting) => (
          <li key={setting.slug} className="flex">
            <QuoteSettingCard setting={setting} showDescription={showDescriptions} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function QuoteSettingCard({
  setting: { slug, title, description, Icon },
  showDescription,
}: {
  setting: (typeof settings)[number];
  showDescription: boolean;
}) {
  return (
    <article className="flex min-h-36 w-full flex-col rounded-xl border border-slate-200/90 bg-white p-4">
      <div className="flex items-center gap-2.5">
        <Icon size={17} strokeWidth={1.8} className="shrink-0 text-slate-600" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
      </div>
      {showDescription && <p className="mt-2.5 text-sm leading-5 text-slate-500">{description}</p>}
      <div className="mt-auto flex justify-end pt-3">
        <Link
          to={`/quotes/settings/${slug}`}
          aria-label={`Manage ${title}`}
          className="inline-flex min-h-8 items-center rounded-md border border-slate-200 px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
        >
          Manage
        </Link>
      </div>
    </article>
  );
}

export function QuoteSettingPlaceholderPage() {
  const { setting: slug } = useParams();
  const setting = settings.find((item) => item.slug === slug);

  if (!setting) return <Navigate to="/quotes/settings" replace />;

  return (
    <div className="space-y-4">
      <Link
        to="/quotes/settings"
        className="inline-flex items-center gap-2 text-sm font-medium text-emerald-800 hover:underline"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        Back to quote settings
      </Link>
      <h1 className={headingClass}>{setting.title}</h1>
      <p className="rounded-xl border border-slate-200/90 bg-white p-4 text-sm text-slate-600">
        Settings for {setting.title.toLowerCase()} are coming in a later step.
      </p>
    </div>
  );
}
