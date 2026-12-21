import { useState, useEffect, useCallback } from "react";
import { WatchlistContext } from "./watchlistContext";
import {
  getWatchlist,
  addWatchlistItem,
  removeWatchlistItem,
  clearWatchlistItems
} from "../api/apiService";

const STORAGE_KEY = "app_watchlist";

export function WatchlistProvider({ children }) {
  const [watchlist, setWatchlist] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Hydrate and merge with backend MongoDB watchlist on mount
  useEffect(() => {
    let mounted = true;
    getWatchlist()
      .then((res) => {
        if (!mounted || !Array.isArray(res?.data)) return;
        const remoteItems = res.data;

        setWatchlist((prev) => {
          const merged = new Map();
          remoteItems.forEach((item) => {
            if (item?.fullName) merged.set(item.fullName.toLowerCase(), item);
          });
          // Preserve any local-only items and push them to backend
          prev.forEach((item) => {
            if (item?.fullName && !merged.has(item.fullName.toLowerCase())) {
              merged.set(item.fullName.toLowerCase(), item);
              addWatchlistItem({
                owner: item.owner,
                repo: item.repo,
                note: item.note || "",
                metadata: {
                  stars: item.stars || 0,
                  forks: item.forks || 0,
                  language: item.language || null,
                  description: item.description || ""
                }
              }).catch(() => {});
            }
          });
          return Array.from(merged.values());
        });
      })
      .catch(() => {
        // Fallback silently to localStorage if backend is unreachable
      });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(watchlist));
    } catch {
      // ignore storage quota errors
    }
  }, [watchlist]);

  const isWatchlisted = useCallback(
    (fullName) => {
      if (!fullName) return false;
      return watchlist.some(
        (item) => item.fullName.toLowerCase() === fullName.toLowerCase()
      );
    },
    [watchlist]
  );

  const addToWatchlist = useCallback((repo, note = "") => {
    if (!repo || !repo.fullName) return;
    const [ownerPart, namePart] = repo.fullName.split("/");
    const entry = {
      owner: repo.owner?.login || repo.owner || ownerPart,
      repo: repo.name || repo.repo || namePart,
      fullName: repo.fullName,
      description: repo.description || "",
      stars: Number(repo.stars || repo.stargazers_count || 0),
      forks: Number(repo.forks || repo.forks_count || 0),
      language: repo.language || "Unknown",
      note: note.trim(),
      addedAt: new Date().toISOString()
    };

    setWatchlist((prev) => {
      const exists = prev.some(
        (item) => item.fullName.toLowerCase() === repo.fullName.toLowerCase()
      );
      if (exists) return prev;
      return [entry, ...prev];
    });

    addWatchlistItem({
      owner: entry.owner,
      repo: entry.repo,
      note: entry.note,
      metadata: {
        stars: entry.stars,
        forks: entry.forks,
        language: entry.language,
        description: entry.description
      }
    }).catch(() => {});
  }, []);

  const removeFromWatchlist = useCallback((fullName) => {
    if (!fullName) return;
    const [owner, repo] = fullName.split("/");

    setWatchlist((prev) =>
      prev.filter(
        (item) => item.fullName.toLowerCase() !== fullName.toLowerCase()
      )
    );

    if (owner && repo) {
      removeWatchlistItem(owner, repo).catch(() => {});
    }
  }, []);

  const toggleWatchlist = useCallback(
    (repo, note = "") => {
      if (!repo || !repo.fullName) return;
      if (isWatchlisted(repo.fullName)) {
        removeFromWatchlist(repo.fullName);
      } else {
        addToWatchlist(repo, note);
      }
    },
    [isWatchlisted, addToWatchlist, removeFromWatchlist]
  );

  const updateNote = useCallback((fullName, newNote) => {
    if (!fullName) return;
    let targetItem = null;
    setWatchlist((prev) =>
      prev.map((item) => {
        if (item.fullName.toLowerCase() === fullName.toLowerCase()) {
          targetItem = { ...item, note: newNote };
          return targetItem;
        }
        return item;
      })
    );

    if (targetItem) {
      addWatchlistItem({
        owner: targetItem.owner,
        repo: targetItem.repo,
        note: newNote,
        metadata: {
          stars: targetItem.stars,
          forks: targetItem.forks,
          language: targetItem.language,
          description: targetItem.description
        }
      }).catch(() => {});
    }
  }, []);

  const clearWatchlist = useCallback(() => {
    setWatchlist([]);
    clearWatchlistItems().catch(() => {});
  }, []);

  const exportWatchlist = useCallback(() => {
    const dataStr =
      "data:text/json;charset=utf-8," +
      encodeURIComponent(JSON.stringify(watchlist, null, 2));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute(
      "download",
      `github-analyzer-watchlist-${new Date().toISOString().slice(0, 10)}.json`
    );
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  }, [watchlist]);

  const importWatchlist = useCallback((importedItems) => {
    if (!Array.isArray(importedItems)) return 0;
    let addedCount = 0;
    const toSync = [];

    setWatchlist((prev) => {
      const map = new Map();
      prev.forEach((item) => map.set(item.fullName.toLowerCase(), item));
      importedItems.forEach((item) => {
        if (item && item.fullName && !map.has(item.fullName.toLowerCase())) {
          const entry = {
            ...item,
            addedAt: item.addedAt || new Date().toISOString()
          };
          map.set(item.fullName.toLowerCase(), entry);
          toSync.push(entry);
          addedCount++;
        }
      });
      return Array.from(map.values());
    });

    toSync.forEach((entry) => {
      const [ownerPart, namePart] = entry.fullName.split("/");
      addWatchlistItem({
        owner: entry.owner || ownerPart,
        repo: entry.repo || namePart,
        note: entry.note || "",
        metadata: {
          stars: entry.stars || 0,
          forks: entry.forks || 0,
          language: entry.language || null,
          description: entry.description || ""
        }
      }).catch(() => {});
    });

    return addedCount;
  }, []);

  return (
    <WatchlistContext.Provider
      value={{
        watchlist,
        count: watchlist.length,
        isWatchlisted,
        addToWatchlist,
        removeFromWatchlist,
        toggleWatchlist,
        updateNote,
        clearWatchlist,
        exportWatchlist,
        importWatchlist
      }}
    >
      {children}
    </WatchlistContext.Provider>
  );
}
