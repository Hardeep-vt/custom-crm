import { Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider";

export function RequireAuth() {
  const { user, isLoading, authError, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f7f6] text-sm text-slate-500">
        Checking your session…
      </div>
    );
  }

  if (authError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f5f7f6] px-5">
        <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-slate-800">Session check unavailable</h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">{authError}</p>
          <button
            type="button"
            onClick={() => {
              logout();
              navigate("/login", {
                replace: true,
                state: { from: location.pathname + location.search + location.hash },
              });
            }}
            className="mt-6 rounded-xl bg-[#18342d] px-5 py-3 text-sm font-semibold text-white hover:bg-[#24483e]"
          >
            Try again
          </button>
        </section>
      </main>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <Outlet />;
}
