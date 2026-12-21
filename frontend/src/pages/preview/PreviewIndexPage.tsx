import { Link } from 'react-router-dom'

export default function PreviewIndexPage() {
  return (
    <main className="mobile-page">
      <h1>UI Preview</h1>
      <p className="product-meta">
        Dev-only routes for reviewing UI without backend auth. All wellness metrics marked Preview
        use mock data.
      </p>
      <ul className="preview-links">
        <li>
          <Link to="/preview/dashboard">
            Today — summary view (mock data)
            <span className="preview-links-sub">
              One dominant readout per domain (Nutrition, Health, Sleep) + split-FAB quick-add dock
            </span>
          </Link>
        </li>
        <li>
          <Link to="/preview/health">
            Health (mock data)
            <span className="preview-links-sub">
              Steps, active minutes, water (API), weight trend (API), optional RHR/HRV/mood
            </span>
          </Link>
        </li>
        <li>
          <Link to="/preview/sleep">
            Sleep (mock data)
            <span className="preview-links-sub">
              Duration, quality score, bedtime/wake window, sleep stages, 7-night trends
            </span>
          </Link>
        </li>
        <li>
          <Link to="/preview/diary">Diary (mock data)</Link>
        </li>
        <li>
          <Link to="/preview/analytics">Analytics (mock data)</Link>
        </li>
        <li>
          <Link to="/preview/lookup">Lookup (dev view)</Link>
        </li>
      </ul>
    </main>
  )
}
