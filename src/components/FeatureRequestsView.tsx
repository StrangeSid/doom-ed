import { useEffect, useState, type FormEvent } from "react";
import type { FeatureRequestCategory, FeatureRequestRow } from "../types.ts";
import {
  createFeatureRequest,
  getFeatureRequests,
  toggleFeatureRequestVote,
} from "../lib/api.ts";

const CATEGORY_OPTIONS: Array<{ value: FeatureRequestCategory; label: string }> = [
  { value: "drills", label: "Drills" },
  { value: "terminle", label: "Terminle" },
  { value: "topics", label: "Topics & Scope" },
  { value: "ai", label: "AI Review / Shuffle" },
  { value: "other", label: "Other" },
];

const STATUS_CLASS: Record<FeatureRequestRow["status"], string> = {
  open: "pill",
  planned: "pill pill-accent",
  shipped: "pill pill-ok",
};

export function FeatureRequestsView() {
  const [requests, setRequests] = useState<FeatureRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [category, setCategory] = useState<FeatureRequestCategory>("drills");
  const [submitting, setSubmitting] = useState(false);
  const [votingId, setVotingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getFeatureRequests()
      .then((res) => {
        if (active) setRequests(res.requests ?? []);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load feature requests");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || submitting) return;
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await createFeatureRequest({
        title: title.trim(),
        details: details.trim(),
        category,
      });
      setRequests((prev) => [res.request, ...prev]);
      setTitle("");
      setDetails("");
      setSuccessMsg("Feature request submitted.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit feature request");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVote = async (requestId: string) => {
    if (votingId) return;
    setVotingId(requestId);
    setError(null);
    try {
      const res = await toggleFeatureRequestVote(requestId);
      setRequests((prev) =>
        prev.map((item) =>
          item.id === requestId
            ? {
                ...item,
                upvotesCount: res.upvotesCount,
                userUpvoted: res.userUpvoted,
              }
            : item,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update vote");
    } finally {
      setVotingId(null);
    }
  };

  return (
    <div className="page-narrow stack-lg">
      <div className="home-header-row">
        <div>
          <h1 className="home-title">Feature Requests</h1>
          <p className="home-sub">
            Suggest improvements, new study tools, or workflow fixes for doom-ed.
          </p>
        </div>
      </div>

      <form className="card stack-md" onSubmit={handleSubmit}>
        <div className="row-between">
          <span className="micro-label">Submit a request</span>
          <div className="row" style={{ gap: 6 }}>
            <label htmlFor="fr-category" className="muted" style={{ fontSize: 12.5 }}>
              Area:
            </label>
            <select
              id="fr-category"
              name="category"
              className="select"
              style={{ width: "auto", minWidth: 150, padding: "6px 10px" }}
              value={category}
              onChange={(e) => setCategory(e.target.value as FeatureRequestCategory)}
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="label" htmlFor="fr-title">
            Title
          </label>
          <input
            id="fr-title"
            name="title"
            className="input"
            type="text"
            minLength={3}
            maxLength={140}
            required
            placeholder="e.g. Add Physics Formula Booklet quick lookup in Drill"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div>
          <label className="label" htmlFor="fr-details">
            Details (optional)
          </label>
          <textarea
            id="fr-details"
            name="details"
            className="textarea"
            maxLength={1500}
            placeholder="What would make studying or drilling smoother for you?"
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
        </div>

        {error && <div className="banner banner-error">{error}</div>}
        {successMsg && <div className="banner banner-ok">{successMsg}</div>}

        <div className="row-between">
          <span className="muted" style={{ fontSize: 12.5 }}>
            Requests are shared with all students so popular ideas rise to the top.
          </span>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting || title.trim().length < 3}
          >
            {submitting ? "Submitting..." : "Submit Request"}
          </button>
        </div>
      </form>

      <div className="stack-sm">
        <div className="row-between">
          <span className="micro-label">Community Requests</span>
          <span className="muted mono" style={{ fontSize: 12.5 }}>
            {requests.length} {requests.length === 1 ? "request" : "requests"}
          </span>
        </div>

        {loading ? (
          <div className="card">
            <span className="muted">Loading requests...</span>
          </div>
        ) : requests.length === 0 ? (
          <div className="card">
            <p className="muted" style={{ margin: 0 }}>
              No feature requests yet. Submit the first one above.
            </p>
          </div>
        ) : (
          <div className="stack-sm">
            {requests.map((req) => (
              <div key={req.id} className="fr-item">
                <div className="stack-sm" style={{ flex: 1, minWidth: 0, gap: 6 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <span className={STATUS_CLASS[req.status]}>{req.status}</span>
                    <span className="pill mono">{req.category}</span>
                    <span className="muted" style={{ fontSize: 12 }}>
                      by {req.authorName}
                    </span>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: "0.96rem" }}>{req.title}</div>
                  {req.details && (
                    <p
                      className="muted"
                      style={{ margin: 0, fontSize: "0.875rem", whiteSpace: "pre-wrap" }}
                    >
                      {req.details}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  className={`fr-vote-btn ${req.userUpvoted ? "voted" : ""}`}
                  aria-pressed={req.userUpvoted}
                  aria-label={`Upvote ${req.title} (${req.upvotesCount} votes)`}
                  disabled={votingId === req.id}
                  onClick={() => handleVote(req.id)}
                >
                  <svg
                    className="ico"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m18 15-6-6-6 6" />
                  </svg>
                  <span>{req.upvotesCount}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
