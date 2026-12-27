import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  createPortalLink,
  managePortalLinks,
  revokePortalLink,
  type PortalEventKind,
} from "../api/quotePortal";

const button =
  "min-h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const input = "min-h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm";
const eventLabels: Record<PortalEventKind, string> = {
  viewed: "Viewed quote",
  downloaded: "Downloaded PDF",
  accepted: "Accepted quote",
  rejected: "Rejected quote",
  commented: "Submitted a comment",
};

export function QuotePortalLinks({
  quoteId,
  quoteExpiry,
}: {
  quoteId: string;
  quoteExpiry: string;
}) {
  const queryClient = useQueryClient();
  const queryKey = ["quote-portal-links", quoteId];
  const today = new Date().toISOString().slice(0, 10);
  const [expiresOn, setExpiresOn] = useState(quoteExpiry);
  const [sharing, setSharing] = useState<{ id: string; url: string } | null>(null);
  const [notice, setNotice] = useState("");
  const links = useQuery({
    queryKey,
    queryFn: ({ signal }) => managePortalLinks(quoteId, signal),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const create = useMutation({
    mutationFn: () => createPortalLink(quoteId, expiresOn),
    onSuccess: async (link) => {
      const url = new URL("/quotation", window.location.origin);
      url.hash = link.token;
      setSharing({ id: link.id, url: url.href });
      setNotice("");
      await queryClient.invalidateQueries({ queryKey });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokePortalLink(quoteId, id),
    onSuccess: async (link) => {
      setSharing((current) => (current?.id === link.id ? null : current));
      setNotice("Quotation link revoked.");
      await queryClient.invalidateQueries({ queryKey });
    },
  });

  return (
    <section className="max-w-2xl space-y-4 rounded-2xl border border-slate-200/90 bg-white p-5 text-sm">
      <h2 className="text-base font-semibold text-slate-800">Customer quotation portal</h2>
      {quoteExpiry >= today ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!create.isPending) create.mutate();
          }}
        >
          <div className="flex flex-wrap items-end gap-2">
            <label className="space-y-1">
              <span className="block font-medium">Link expiry date (UTC)</span>
              <input
                className={input}
                type="date"
                min={today}
                max={quoteExpiry}
                required
                value={expiresOn}
                disabled={create.isPending}
                onChange={(event) => setExpiresOn(event.target.value)}
              />
            </label>
            <button className={button} disabled={create.isPending}>
              {create.isPending ? "Creating…" : "Create customer link"}
            </button>
          </div>
        </form>
      ) : (
        <p className="text-slate-600">This quotation has expired.</p>
      )}
      {sharing && (
        <div className="space-y-2 rounded-xl bg-emerald-50 p-3">
          <label className="block space-y-1">
            <span className="font-medium">Customer link</span>
            <input
              className={input + " w-full"}
              readOnly
              value={sharing.url}
              onFocus={(event) => event.target.select()}
            />
          </label>
          <p className="text-slate-700">
            Anyone with this link can view and respond to the quote until the link expires or is
            revoked. Copy it now to share it.
          </p>
          <button
            type="button"
            className={button}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(sharing.url);
                setNotice("Customer link copied.");
              } catch {
                setNotice("Select the customer link to copy it.");
              }
            }}
          >
            Copy link
          </button>
        </div>
      )}
      {notice && (
        <p role="status" className="text-emerald-800">
          {notice}
        </p>
      )}
      {(links.error || create.error || revoke.error) && (
        <p role="alert" className="text-rose-700">
          {(links.error ?? create.error ?? revoke.error)?.message}
        </p>
      )}
      {links.isPending && <p role="status">Loading customer links…</p>}
      {links.data && (
        <>
          <div className="space-y-2">
            <h3 className="font-semibold">Shared links</h3>
            {links.data.links.length === 0 && (
              <p className="text-slate-600">No customer links yet.</p>
            )}
            {links.data.links.length > 0 && (
              <ul className="divide-y divide-slate-100">
                {links.data.links.map((link) => (
                  <li
                    key={link.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <div>
                      <p className="font-medium">
                        {link.revoked ? "Revoked" : link.expires_on < today ? "Expired" : "Active"}
                        {link.viewed && " · Viewed"}
                      </p>
                      <p className="text-slate-600">
                        Created {new Date(link.created_at).toLocaleString()} · Expires{" "}
                        {link.expires_on} UTC
                      </p>
                    </div>
                    {!link.revoked && (
                      <button
                        type="button"
                        className={button}
                        disabled={revoke.isPending}
                        onClick={() => {
                          if (window.confirm("Revoke this customer link immediately?"))
                            revoke.mutate(link.id);
                        }}
                      >
                        Revoke link
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="space-y-2">
            <h3 className="font-semibold">Recent customer activity</h3>
            {links.data.decision && (
              <p className="text-emerald-800">{eventLabels[links.data.decision]}</p>
            )}
            {links.data.events.length === 0 && (
              <p className="text-slate-600">No customer activity yet.</p>
            )}
            {links.data.events.length > 0 && (
              <ul className="divide-y divide-slate-100">
                {links.data.events.map((event) => (
                  <li key={event.id} className="py-2">
                    <span className="font-medium">{eventLabels[event.kind]}</span>{" "}
                    <time className="text-slate-600" dateTime={event.created_at}>
                      {new Date(event.created_at).toLocaleString()}
                    </time>
                    {event.detail && (
                      <p className="mt-1 wrap-break-word whitespace-pre-wrap">{event.detail}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
