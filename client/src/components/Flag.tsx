import { flagUrl, type Country } from '../lib/countries';

export default function Flag({ country }: { country: Country }) {
  if (!country.alpha2) return <span className="flag">🏳️</span>;
  return <span className="fi flag" style={{ backgroundImage: `url(${flagUrl(country.alpha2)})` }} role="img" aria-label={`${country.name} flag`} />;
}
