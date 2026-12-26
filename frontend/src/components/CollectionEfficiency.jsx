import {
  CalendarDays,
  Wallet,
  Clock,
  TrendingUp
} from 'lucide-react'

import '../styles/collection-efficiency.css'

function money(value) {
  if (value == null) return 'N/A'

  return Number(value).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
}

export default function CollectionEfficiency({ data }) {
  if (!data) {
    return <section className="fr-panel">
      <h2>Collection Efficiency</h2>
      <p>Collection efficiency data is unavailable.</p>
    </section>
  }

  if (!data.available) {
    return <section className="fr-panel">
      <h2>Collection Efficiency</h2>
      <p className="fr-review-warning" role="alert">
        {data.review_required} installment(s) require
        financial review.
      </p>
    </section>
  }

  const rate = data.collection_efficiency == null
    ? null
    : Number(data.collection_efficiency)

  const cards = [
    {
      title: 'Scheduled Due',
      value: money(data.scheduled_due),
      icon: CalendarDays,
      tone: 'blue'
    },
    {
      title: 'Amount Recovered',
      value: money(data.amount_recovered),
      icon: Wallet,
      tone: 'green'
    },
    {
      title: 'Pending Collection',
      value: money(data.pending_collection),
      icon: Clock,
      tone: 'red'
    },
    {
      title: 'Collection Efficiency',
      value: rate === null
        ? 'N/A'
        : `${rate.toFixed(2)}%`,
      icon: TrendingUp,
      tone: 'purple'
    }
  ]

  const timing = [
    ['Early Collection', data.early_collection, 'green'],
    ['On-time Collection', data.on_time_collection, 'blue'],
    ['Late Collection', data.late_collection, 'gold'],
    ['Pending Collection', data.pending_collection, 'red']
  ]

  const scheduled = Number(data.scheduled_due)

  return <section className="ce-section">

    <div className="fr-heading">
      <div>
        <h2>Collection Efficiency</h2>
        <p>
          Scheduled dues from {data.from} to {data.to}
        </p>
      </div>
    </div>

    <div className="ce-grid">
      {cards.map(card => {
        const Icon = card.icon

        return <article
          className={`ce-card ce-${card.tone}`}
          key={card.title}
        >
          <div className="ce-card-heading">
            <span>{card.title}</span>
            <Icon size={22}/>
          </div>

          <strong>{card.value}</strong>
        </article>
      })}
    </div>

    <div className="ce-details">

      <section className="fr-panel">
        <h2>Collection Performance</h2>

        {rate === null
          ? <p>No installments scheduled for this period.</p>
          : <div className="ce-rate">
              <strong>{rate.toFixed(2)}%</strong>
              <div className="ce-track">
                <div
                  className="ce-fill ce-fill-green"
                  style={{
                    width: `${Math.min(100, Math.max(0, rate))}%`
                  }}
                />
              </div>
            </div>
        }

        {timing.map(([label, value, tone]) =>
          <div className="ce-performance-row" key={label}>
            <div className="ce-performance-label">
              <span>{label}</span>
              <strong>{money(value)}</strong>
            </div>

            <div className="ce-track">
              <div
                className={`ce-fill ce-fill-${tone}`}
                style={{
                  width: `${scheduled > 0
                    ? Math.min(100, Math.max(
                        0, Number(value) / scheduled * 100
                      ))
                    : 0}%`
                }}
              />
            </div>
          </div>
        )}
      </section>

      <section className="fr-panel">
        <h2>Installment Status</h2>

        {[
          ['Scheduled Installments', data.installment_count],
          ['Fully Paid', data.fully_paid_count],
          ['Partially Paid', data.partial_paid_count],
          ['Unpaid', data.unpaid_count]
        ].map(([label, value]) =>
          <div className="ce-status-row" key={label}>
            <span>{label}</span>
            <strong>
              {Number(value).toLocaleString('en-IN')}
            </strong>
          </div>
        )}
      </section>

    </div>

    <p className="fr-note">
      Collection efficiency measures payments allocated
      to installments due within the selected period,
      received through the report end date.
      Early payments are included.
      This is separate from principal recovery rate.
    </p>

  </section>
}
