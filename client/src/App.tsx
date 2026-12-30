import { Route, Routes } from 'react-router';
import HomePage from './pages/HomePage';
import CountryPage from './pages/CountryPage';
import SettingsPage from './pages/SettingsPage';

export default function App() {
  return (
    <Routes>
      {/* One element for both addresses, so scrolling between them doesn't rebuild the globe. */}
      <Route element={<HomePage />}>
        <Route path="/" element={null} />
        <Route path="/globe" element={null} />
        <Route path="*" element={null} />
      </Route>
      <Route path="/country/:iso" element={<CountryPage />} />
      <Route path="/country/:iso/:province" element={<CountryPage />} />
      <Route path="/settings" element={<SettingsPage />} />
    </Routes>
  );
}
