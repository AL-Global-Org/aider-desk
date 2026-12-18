import type { ChangeEvent, MouseEvent } from 'react';
import { capabilityName, platformNames, Sort, Source, type Listing } from './catalog';
import styles from './marketplace.module.css';

export type FilterEvent = ChangeEvent<HTMLInputElement | HTMLSelectElement> | MouseEvent<HTMLButtonElement>;
const sources = ['', Source.Official, Source.Community];

type Props = {
  listings: Listing[];
  source: string;
  capability: string;
  platform: string;
  sort: string;
  onChange: (event: FilterEvent) => void;
};
export const ExtensionFilters = ({ listings, source, capability, platform, sort, onChange }: Props) => {
  const capabilities = [...new Set(listings.flatMap((item) => item.capabilities))].sort();
  return (
    <div className={styles.filters}>
      <div className={styles.sources} role="group" aria-label="Extension source">
        {sources.map((value) => (
          <button key={value} type="button" name="source" value={value} aria-pressed={source === value} onClick={onChange}>
            {value || 'All'}
          </button>
        ))}
      </div>
      <select name="capability" aria-label="Capability" value={capability} onChange={onChange}>
        <option value="">All capabilities</option>
        {capabilities.map((cap) => (
          <option key={cap} value={cap}>
            {capabilityName(cap)}
          </option>
        ))}
      </select>
      <select name="platform" aria-label="Platform" value={platform} onChange={onChange}>
        <option value="">All platforms</option>
        {Object.entries(platformNames).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      <select name="sort" aria-label="Sort by" value={sort} onChange={onChange}>
        <option value={Sort.Popular}>Most installed</option>
        <option value={Sort.Updated}>Recently updated</option>
        <option value={Sort.Name}>Alphabetical</option>
      </select>
    </div>
  );
};
