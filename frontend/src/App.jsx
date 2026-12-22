import { useState, useEffect, lazy, Suspense } from "react";
import { Routes, Route } from "react-router-dom";
import Navbar from "./components/Navbar";
import CommandPalette from "./components/CommandPalette";
import LoadingSpinner from "./components/LoadingSpinner";

const Home = lazy(() => import("./pages/Home"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Languages = lazy(() => import("./pages/Languages"));
const Commits = lazy(() => import("./pages/Commits"));
const Contributors = lazy(() => import("./pages/Contributors"));
const Issues = lazy(() => import("./pages/Issues"));
const PullRequests = lazy(() => import("./pages/PullRequests"));
const Quality = lazy(() => import("./pages/Quality"));
const CIHealth = lazy(() => import("./pages/CIHealth"));
const Complexity = lazy(() => import("./pages/Complexity"));
const Security = lazy(() => import("./pages/Security"));
const SBOM = lazy(() => import("./pages/SBOM"));
const AIInsights = lazy(() => import("./pages/AIInsights"));
const Activity = lazy(() => import("./pages/Activity"));
const Trends = lazy(() => import("./pages/Trends"));
const TechStack = lazy(() => import("./pages/TechStack"));
const Releases = lazy(() => import("./pages/Releases"));
const Report = lazy(() => import("./pages/Report"));
const Compare = lazy(() => import("./pages/Compare"));
const DeveloperProfile = lazy(() => import("./pages/DeveloperProfile"));
const OrgDashboard = lazy(() => import("./pages/OrgDashboard"));
const Watchlist = lazy(() => import("./pages/Watchlist"));
const Discovery = lazy(() => import("./pages/Discovery"));
const ApiDocs = lazy(() => import("./pages/ApiDocs"));
const Alerts = lazy(() => import("./pages/Alerts"));
const NotFound = lazy(() => import("./pages/NotFound"));

function App() {
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e) => {
      // Ctrl+K or Cmd+K
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <div className="app">
      <Navbar onOpenPalette={() => setPaletteOpen(true)} />
      <CommandPalette isOpen={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <main className="main-content">
        <Suspense fallback={<LoadingSpinner message="Loading page..." />}>
          <Routes>
          <Route path="/" element={<Home />} />
          <Route
            path="/dashboard/:owner/:repo"
            element={<Dashboard />}
          />
          <Route
            path="/languages/:owner/:repo"
            element={<Languages />}
          />
          <Route
            path="/techstack/:owner/:repo"
            element={<TechStack />}
          />
          <Route
            path="/commits/:owner/:repo"
            element={<Commits />}
          />
          <Route
            path="/contributors/:owner/:repo"
            element={<Contributors />}
          />
          <Route
            path="/issues/:owner/:repo"
            element={<Issues />}
          />
          <Route
            path="/prs/:owner/:repo"
            element={<PullRequests />}
          />
          <Route
            path="/releases/:owner/:repo"
            element={<Releases />}
          />
          <Route
            path="/quality/:owner/:repo"
            element={<Quality />}
          />
          <Route
            path="/ci/:owner/:repo"
            element={<CIHealth />}
          />
          <Route
            path="/complexity/:owner/:repo"
            element={<Complexity />}
          />
          <Route
            path="/security/:owner/:repo"
            element={<Security />}
          />
          <Route
            path="/sbom/:owner/:repo"
            element={<SBOM />}
          />
          <Route
            path="/ai/:owner/:repo"
            element={<AIInsights />}
          />
          <Route
            path="/activity/:owner/:repo"
            element={<Activity />}
          />
          <Route
            path="/trends/:owner/:repo"
            element={<Trends />}
          />
          <Route
            path="/report/:owner/:repo"
            element={<Report />}
          />
          <Route
            path="/compare"
            element={<Compare />}
          />
          <Route
            path="/compare/:owner1/:repo1/:owner2/:repo2"
            element={<Compare />}
          />
          <Route
            path="/user"
            element={<DeveloperProfile />}
          />
          <Route
            path="/user/:username"
            element={<DeveloperProfile />}
          />
          <Route
            path="/org"
            element={<OrgDashboard />}
          />
          <Route
            path="/org/:org"
            element={<OrgDashboard />}
          />
          <Route
            path="/watchlist"
            element={<Watchlist />}
          />
          <Route
            path="/discover"
            element={<Discovery />}
          />
          <Route
            path="/trending"
            element={<Discovery />}
          />
          <Route
            path="/docs"
            element={<ApiDocs />}
          />
          <Route
            path="/api-docs"
            element={<ApiDocs />}
          />
          <Route
            path="/alerts"
            element={<Alerts />}
          />
          <Route
            path="/webhooks"
            element={<Alerts />}
          />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      </main>
    </div>
  );
}

export default App;