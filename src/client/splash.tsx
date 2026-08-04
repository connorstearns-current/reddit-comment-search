import './index.css';

import { context, requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

export const Splash = () => {
  return (
    <main className="splash-shell">
      <section className="splash-card">
        <div className="eyebrow">Community research</div>
        <h1>Turn Reddit comments into structured insight.</h1>
        <p>
          Review public posts and comments from this community, identify
          frequently used language, and export the results for deeper
          analysis.
        </p>

        <button
          className="primary-button"
          onClick={(event) =>
            requestExpandedMode(event.nativeEvent, 'game')
          }
        >
          Open research dashboard
        </button>

        <small>
          Signed in as u/{context.username ?? 'anonymous'}. Results are
          generated on demand and are not stored by this app.
        </small>
      </section>
    </main>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
