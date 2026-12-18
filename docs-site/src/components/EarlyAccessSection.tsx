import { useState } from 'react';
import useBrokenLinks from '@docusaurus/useBrokenLinks';
import { ArrowRightIcon, LayersIcon, ShieldIcon } from './Icons';
import { Product, WaitlistDialog } from './WaitlistDialog';
import styles from './EarlyAccessSection.module.css';

const SECTION_ID = 'early-access';

const PRODUCTS = [
  {
    name: Product.Teams,
    icon: LayersIcon,
    tagline: 'Teach one agent. Share the lesson with your team.',
    features: [
      [
        'Shared AI memory',
        'Approve a repository rule or an architectural decision once. Shared vector memory brings it to every teammate’s agent when it’s relevant.',
      ],
      [
        'Agent profiles and workflows',
        'Share agent profiles, skills, workflows, and MCP configurations so new teammates start with the same setup.',
      ],
      [
        'Governance and audit logs',
        'Set team policies, require approval for sensitive actions, and review who approved what.',
      ],
    ],
  },
  {
    name: Product.Cloud,
    icon: ShieldIcon,
    tagline: 'Keep working where you left off, on any device.',
    features: [
      [
        'Zero-knowledge sync',
        'Sync tasks, memories, agent profiles, and settings with end-to-end encryption. Your device encrypts them before upload.',
      ],
      [
        'Remote review and approvals',
        'Leave a task running on your workstation. Review plans and approve or reject actions from your phone or browser.',
      ],
      [
        'Session handoff',
        'Pause a worktree session on your desktop and resume it on your laptop without starting over.',
      ],
    ],
  },
];

export const EarlyAccessSection = () => {
  useBrokenLinks().collectAnchor(SECTION_ID);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  const handleClose = () => setSelectedProduct(null);

  return (
    <section id={SECTION_ID} className={styles.section} aria-labelledby="early-access-title">
      <header className={styles.header}>
        <span className={styles.badge}>Early Access Waitlist</span>
        <h2 id="early-access-title">What should we build next?</h2>
        <p>
          We’re exploring two optional services for AiderDesk. Join one waitlist or both to tell us what matters to you.
        </p>
      </header>
      <div className={styles.grid}>
        {PRODUCTS.map(({ name, icon: Icon, tagline, features }) => {
          const handleJoin = () => setSelectedProduct(name);
          return (
            <article key={name} className={styles.card}>
              <div className={styles.title}>
                <Icon size={24} />
                <h3>AiderDesk {name}</h3>
                <span className={styles.badge}>Coming soon</span>
              </div>
              <p>{tagline}</p>
              <dl>
                {features.map(([title, description]) => (
                  <div key={title}>
                    <dt>{title}</dt>
                    <dd>{description}</dd>
                  </div>
                ))}
              </dl>
              <button type="button" className={styles.primary} onClick={handleJoin} aria-haspopup="dialog">
                Join {name} Waitlist <ArrowRightIcon size={16} />
              </button>
            </article>
          );
        })}
      </div>
      <p className={styles.note}>
        <strong>Desktop stays free forever.</strong> Local-first, open source under Apache 2.0, and zero markup when you
        bring your own keys.
      </p>
      {selectedProduct && <WaitlistDialog product={selectedProduct} onClose={handleClose} />}
    </section>
  );
};
