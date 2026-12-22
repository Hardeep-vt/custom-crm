import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserCheck, X } from "lucide-react";
import { useState } from "react";

import { apiFetch } from "../api/client";
import { reassignCompany, reassignDeal } from "../api/lead";

interface CRMUser {
  id: string;
  name: string;
  email: string;
  role: string;
  team: string;
}

interface ReassignModalProps {
  mode: "company" | "deal";
  recordId: string;
  recordName: string;
  currentOwnerId: string;
  onClose: () => void;
  onDone: (summary: string) => void;
}

export function ReassignModal({
  mode,
  recordId,
  recordName,
  currentOwnerId,
  onClose,
  onDone,
}: ReassignModalProps) {
  const queryClient = useQueryClient();
  const [newOwnerId, setNewOwnerId] = useState(currentOwnerId);
  const [moveOpenDeals, setMoveOpenDeals] = useState(true);
  const [moveContacts, setMoveContacts] = useState(true);
  const [moveOpenTasks, setMoveOpenTasks] = useState(true);

  const usersQuery = useQuery({
    queryKey: ["users"],
    queryFn: async ({ signal }) => {
      const res = await apiFetch("/api/users", { signal });
      if (!res.ok) throw new Error("Could not load users");
      return (await res.json()) as CRMUser[];
    },
  });

  const mutation = useMutation({
    mutationFn: async () => {
      if (mode === "company") {
        return reassignCompany(recordId, {
          new_owner_id: newOwnerId,
          move_open_deals: moveOpenDeals,
          move_contacts: moveContacts,
          move_open_tasks: moveOpenTasks,
        });
      }
      return reassignDeal(recordId, {
        new_owner_id: newOwnerId,
        move_open_tasks: moveOpenTasks,
      });
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["company"] }),
        queryClient.invalidateQueries({ queryKey: ["companies"] }),
        queryClient.invalidateQueries({ queryKey: ["deal"] }),
        queryClient.invalidateQueries({ queryKey: ["deals"] }),
        queryClient.invalidateQueries({ queryKey: ["contacts"] }),
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["lead-overview"] }),
      ]);
      if ("moved_deals_count" in result) {
        onDone(
          `Reassigned ${recordName} (${result.moved_deals_count} open deals, ` +
            `${result.moved_contacts_count} contacts, ${result.moved_tasks_count} open tasks moved).`,
        );
      } else {
        onDone(
          `Reassigned ${recordName} (${result.moved_tasks_count} open tasks moved).`,
        );
      }
    },
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Reassign ${mode}`}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <UserCheck size={17} />
            </span>
            <div>
              <h3 className="text-base font-semibold text-[#14211f]">
                Reassign {mode === "company" ? "company" : "deal"}
              </h3>
              <p className="text-xs text-slate-500">{recordName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X size={17} />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <label className="block text-xs font-semibold text-slate-700">
            New owner
            <select
              required
              value={newOwnerId}
              onChange={(e) => setNewOwnerId(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-emerald-600"
            >
              {(usersQuery.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role === "lead" ? "Lead" : "Rep"} · {u.team})
                </option>
              ))}
            </select>
          </label>

          {mode === "company" ? (
            <div className="space-y-2.5 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-700">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Cascade options
              </p>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={moveOpenDeals}
                  onChange={(e) => setMoveOpenDeals(e.target.checked)}
                  className="mt-0.5 accent-emerald-700"
                />
                <span>
                  Move open deals to new owner{" "}
                  <span className="text-slate-400">
                    (closed won/lost deals keep their original owner)
                  </span>
                </span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={moveContacts}
                  onChange={(e) => setMoveContacts(e.target.checked)}
                  className="accent-emerald-700"
                />
                <span>Move contacts at this company</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={moveOpenTasks}
                  onChange={(e) => setMoveOpenTasks(e.target.checked)}
                  className="accent-emerald-700"
                />
                <span>Move open tasks linked to this company</span>
              </label>
            </div>
          ) : (
            <label className="flex items-center gap-2 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={moveOpenTasks}
                onChange={(e) => setMoveOpenTasks(e.target.checked)}
                className="accent-emerald-700"
              />
              <span>Also reassign open tasks linked to this deal</span>
            </label>
          )}
        </div>

        {mutation.isError && (
          <p role="alert" className="mt-3 text-xs text-rose-700">
            {mutation.error.message}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={mutation.isPending || !newOwnerId}
            className="rounded-xl bg-[#18342d] px-4 py-2 text-xs font-semibold text-white hover:bg-[#24483e] disabled:opacity-50"
          >
            {mutation.isPending ? "Reassigning…" : "Confirm reassign"}
          </button>
        </div>
      </form>
    </div>
  );
}
