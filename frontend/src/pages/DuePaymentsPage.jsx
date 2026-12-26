import ModuleExportActions from '../components/ModuleExportActions'
import {loadDuePaymentReport} from '../utils/duePaymentExportConfig'


import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import {
    CalendarDays,
    CalendarClock,
    AlertCircle,
    Wallet,
    RefreshCw,
    Search
} from "lucide-react";

import { getDuePayments } from "../services/api";

import {
    DUE_STATUS_LABELS,
    AGING_BUCKETS,
    formatMoney,
    formatDate,
    summaryValue
} from "../services/duePaymentUi";

import "../styles/due-payments.css";

const PAGE_SIZE = 25;

export default function DuePaymentsPage() {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const [status, setStatus] = useState("ALL");
    const [search, setSearch] = useState("");
    const [from, setFrom] = useState("");
    const [to, setTo] = useState("");
    const [page, setPage] = useState(0);
    const [refresh, setRefresh] = useState(0);

    useEffect(() => {
        let active = true;

        const timer = setTimeout(async () => {
            setLoading(true);
            setError("");

            try {
                const result = await getDuePayments({
                    status,
                    search,
                    from,
                    to,
                    limit: PAGE_SIZE,
                    offset: page * PAGE_SIZE
                });

                if (active) setData(result);

            } catch (err) {
                if (active) {
                    setData(null);
                    setError(
                        err.message ||
                        "Unable to load due payments."
                    );
                }
            } finally {
                if (active) setLoading(false);
            }
        }, 250);

        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [status, search, from, to, page, refresh]);

    const today = summaryValue(
        data?.summary, "DUE_TODAY"
    );

    const upcoming = summaryValue(
        data?.summary, "UPCOMING"
    );

    const overdue = summaryValue(
        data?.summary, "OVERDUE"
    );

    const cards = [
        {
            title: "Today's Due",
            amount: today.outstanding,
            count: `${today.installment_count} installments`,
            icon: CalendarDays,
            color: "blue"
        },
        {
            title: "Upcoming Due",
            amount: upcoming.outstanding,
            count: `${upcoming.installment_count} installments`,
            icon: CalendarClock,
            color: "cyan"
        },
        {
            title: "Total Overdue",
            amount: overdue.outstanding,
            count: `${overdue.installment_count} installments`,
            icon: AlertCircle,
            color: "red"
        },
        {
            title: "Collected Today",
            amount: data?.collections?.collected_today,
            count: `${data?.collections?.receipt_count ?? 0} receipts`,
            icon: Wallet,
            color: "green"
        }
    ];

    function changeFilter(setter, value) {
        setter(value);
        setPage(0);
        setLoading(true);
    }

    function clearFilters() {
        setStatus("ALL");
        setSearch("");
        setFrom("");
        setTo("");
        setPage(0);
    }

    const total = data?.total ?? 0;

    return (
        <div className="dues-page">

            <div className="dues-heading">
                <div>
                    <h1>Due Payments & Overdue Tracking</h1>
                    <p>
                        Monitor installments, outstanding
                        balances and overdue payments.
                    </p>
                </div>

                <div className="module-heading-actions">
                    <button
                        className="dues-button"
                        onClick={() => setRefresh(v => v + 1)}
                        disabled={loading}
                    >
                        <RefreshCw size={16} />
                        Refresh
                    </button>

                    <ModuleExportActions
                        disabled={loading || !data || Boolean(error)}
                        loadReport={() => loadDuePaymentReport({
                            status,
                            search,
                            from,
                            to
                        })}
                    />
                </div>
            </div>

            {error && (
                <div className="dues-error" role="alert">
                    {error}
                </div>
            )}

            {data && (
                <>
                    <div className="dues-summary">
                        {cards.map(card => {
                            const Icon = card.icon;

                            return (
                                <div
                                    key={card.title}
                                    className={
                                        `dues-card ${card.color}`
                                    }
                                >
                                    <div className="dues-card-top">
                                        <span>{card.title}</span>
                                        <Icon size={22} />
                                    </div>

                                    <h2>
                                        {formatMoney(card.amount)}
                                    </h2>

                                    <small>{card.count}</small>
                                </div>
                            );
                        })}
                    </div>

                    <div className="dues-panel">
                        <h3>Overdue Aging Analysis</h3>

                        <div className="dues-aging">
                            {AGING_BUCKETS.map(bucket => {
                                const row = data.aging?.find(
                                    item => item.bucket === bucket
                                );

                                return (
                                    <div
                                        className="dues-aging-item"
                                        key={bucket}
                                    >
                                        <span>{bucket} days</span>

                                        <strong>
                                            {formatMoney(
                                                row?.outstanding ??
                                                "0.00"
                                            )}
                                        </strong>

                                        <small>
                                            {row?.installment_count ?? 0}
                                            {" installments"}
                                        </small>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {data.review_required > 0 && (
                        <div className="dues-warning">
                            {data.review_required} installment(s)
                            require financial review. These are
                            excluded from outstanding summaries.
                        </div>
                    )}
                </>
            )}

            <div className="dues-panel">

                <div className="dues-tabs">
                    {Object.entries(DUE_STATUS_LABELS)
                        .map(([key, label]) => (
                            <button
                                key={key}
                                className={
                                    status === key ? "active" : ""
                                }
                                onClick={() =>
                                    changeFilter(setStatus, key)
                                }
                            >
                                {label}
                            </button>
                        ))}
                </div>

                <div className="dues-filters">
                    <label className="dues-search">
                        <Search size={17} />
                        <input
                            aria-label="Search payments"
                            placeholder="Customer or loan ID"
                            value={search}
                            maxLength={100}
                            onChange={e =>
                                changeFilter(
                                    setSearch, e.target.value
                                )
                            }
                        />
                    </label>

                    <label>
                        From Date
                        <input
                            type="date"
                            value={from}
                            onChange={e =>
                                changeFilter(setFrom, e.target.value)
                            }
                        />
                    </label>

                    <label>
                        To Date
                        <input
                            type="date"
                            value={to}
                            min={from || undefined}
                            onChange={e =>
                                changeFilter(setTo, e.target.value)
                            }
                        />
                    </label>

                    <button
                        className="dues-button"
                        onClick={clearFilters}
                    >
                        Clear Filters
                    </button>
                </div>

                <div className="dues-table-wrap">
                    <table className="dues-table">
                        <thead>
                            <tr>
                                <th>Customer</th>
                                <th>Loan ID</th>
                                <th>Installment</th>
                                <th>Due Date</th>
                                <th>Due Amount</th>
                                <th>Paid Amount</th>
                                <th>Outstanding</th>
                                <th>Overdue Days</th>
                                <th>Due Status</th>
                                <th>Payment Status</th>
                                <th>Action</th>
                            </tr>
                        </thead>

                        <tbody>
                            {loading ? (
                                <tr>
                                    <td colSpan={11}>
                                        Loading payments...
                                    </td>
                                </tr>
                            ) : !data?.items?.length ? (
                                <tr>
                                    <td colSpan={11}>
                                        {error
                                            ? "Payments unavailable"
                                            : "No payments found"}
                                    </td>
                                </tr>
                            ) : data.items.map(row => (
                                <tr key={row.installment_id}>
                                    <td>
                                        <strong>
                                            {row.customer_name}
                                        </strong>
                                        <small>
                                            {row.customer_code}
                                        </small>
                                    </td>

                                    <td>{row.record_code}</td>
                                    <td>{row.installment_no}</td>
                                    <td>{formatDate(row.due_date)}</td>
                                    <td>{formatMoney(row.total_due)}</td>
                                    <td>{formatMoney(row.paid_amount)}</td>

                                    <td className="dues-balance">
                                        {formatMoney(
                                            row.outstanding_amount
                                        )}
                                    </td>

                                    <td>{row.overdue_days ?? "—"}</td>

                                    <td>
                                        <span className={
                                            `dues-status ${row.due_status.toLowerCase()}`
                                        }>
                                            {DUE_STATUS_LABELS[
                                                row.due_status
                                            ]}
                                        </span>
                                    </td>

                                    <td>
                                        <span className={
                                            `dues-status ${row.payment_status.toLowerCase()}`
                                        }>
                                            {row.payment_status.replaceAll(
                                                "_", " "
                                            )}
                                        </span>
                                    </td>

                                    <td>
                                        <Link
                                            className="dues-action"
                                            to={`/collections?loanId=${encodeURIComponent(
                                                row.loan_id
                                            )}&installmentId=${encodeURIComponent(
                                                row.installment_id
                                            )}`}
                                        >
                                            {row.due_status === "PAID"
                                                ? "View"
                                                : row.due_status ===
                                                  "REVIEW_REQUIRED"
                                                    ? "Review"
                                                    : "Collect"}
                                        </Link>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <div className="dues-pagination">
                    <span>
                        {total} records · Page {page + 1}
                    </span>

                    <button
                        disabled={page === 0 || loading}
                        onClick={() => setPage(v => v - 1)}
                    >
                        Previous
                    </button>

                    <button
                        disabled={
                            loading ||
                            (page + 1) * PAGE_SIZE >= total
                        }
                        onClick={() => setPage(v => v + 1)}
                    >
                        Next
                    </button>
                </div>

            </div>
        </div>
    );
}
