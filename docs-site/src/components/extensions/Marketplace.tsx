import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import { useHistory, useLocation } from '@docusaurus/router';
import useIsBrowser from '@docusaurus/useIsBrowser';
import { contributeUrl, filterCatalog, Sort, Source, type Listing } from './catalog';
import { ExtensionFilters, type FilterEvent } from './ExtensionFilters';
import { ExtensionCard } from './ExtensionCard';
import { Featured } from './Featured';
import styles from './marketplace.module.css';

type Props = { listings: Listing[] };
const Marketplace = ({ listings }: Props) => {
  const history = useHistory();
  const location = useLocation();
  const params = new URLSearchParams(useIsBrowser() ? location.search : '');
  const { query, source, capability, platform, sort, results } = filterCatalog(listings, params);

  const handleFilter = (event: FilterEvent) => {
    const { name, value } = event.currentTarget;
    if (value) params.set(name, value);
    else params.delete(name);
    history.replace({ ...location, search: params.toString() });
  };
  const reset = () => history.replace({ ...location, search: '' });
  const filtered = query || capability || platform || source;
  const noCommunity = source === Source.Community && !listings.some((item) => item.source === Source.Community);

  return (
    <Layout
      title="Extensions"
      description="Discover official and community extensions for AiderDesk. Browse tools, model providers, workflows and more."
    >
      <main className={styles.page}>
        <div className={styles.container}>
          <header className={styles.hero}>
            <h1>
              Extend <span>AiderDesk</span>
            </h1>
            <p>Discover tools, providers and workflows from AiderDesk and the community.</p>
            <div className={styles.links}>
              <Link to="/docs/extensions/creating-extensions">Create an extension →</Link>
              <a href={contributeUrl}>Contribute ↗</a>
            </div>
          </header>
          <input
            type="search"
            name="q"
            className={styles.search}
            aria-label="Search extensions"
            placeholder="Search extensions, authors or capabilities…"
            value={query}
            onChange={handleFilter}
          />
          <ExtensionFilters
            listings={listings}
            source={source}
            capability={capability}
            platform={platform}
            sort={sort}
            onChange={handleFilter}
          />
          {!filtered && sort === Sort.Popular && <Featured listings={listings} />}
          <div className={styles.summary}>
            <span role="status">
              {results.length} {results.length === 1 ? 'extension' : 'extensions'}
            </span>
            {filtered && (
              <button type="button" onClick={reset}>
                Clear filters
              </button>
            )}
          </div>
          {results.length ? (
            <div className={styles.grid}>
              {results.map((item) => (
                <ExtensionCard key={item.path} item={item} />
              ))}
            </div>
          ) : (
            <div className={styles.empty}>
              {noCommunity ? (
                <p>
                  No community extensions yet. <a href={contributeUrl}>Contribute the first one →</a>
                </p>
              ) : (
                'No matches. Try another search or clear the filters.'
              )}
            </div>
          )}
        </div>
      </main>
    </Layout>
  );
};

export default Marketplace;
