import { useState } from 'react';
import { PLATFORM_LABELS } from '../domain/conversation';
import { Project } from '../domain/project';
import { ConversationRepository } from '../storage/conversationRepository';
import { FileRepository } from '../storage/fileRepository';
import { ProjectRepository } from '../storage/projectRepository';

interface GlobalSearchPanelProps {
  projectRepository: ProjectRepository;
  conversationRepository: ConversationRepository;
  fileRepository?: FileRepository;
  onSelectProject: (projectId: string) => void;
  onClose: () => void;
}

interface SearchHit {
  key: string;
  kind: 'message' | 'file';
  project: Project;
  title: string;
  subtitle: string;
  snippet: string;
}

export function GlobalSearchPanel({
  projectRepository,
  conversationRepository,
  fileRepository,
  onSelectProject,
  onClose,
}: GlobalSearchPanelProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchHit[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSearch(rawQuery: string) {
    setQuery(rawQuery);
    const trimmed = rawQuery.trim().toLowerCase();
    if (!trimmed) {
      setResults([]);
      setHasSearched(false);
      return;
    }

    setIsSearching(true);
    setError(null);
    try {
      const projects = await projectRepository.listProjects();
      const hits: SearchHit[] = [];

      for (const project of projects) {
        const [convs, files] = await Promise.all([
          conversationRepository.listConversationsByProject(project.id),
          fileRepository ? fileRepository.listFilesByProject(project.id) : Promise.resolve([]),
        ]);

        for (const conv of convs) {
          const msgs = await conversationRepository.getConversationMessages(conv.id);
          const matchingMsg = msgs.find((m) => m.text.toLowerCase().includes(trimmed));
          if (matchingMsg || conv.title.toLowerCase().includes(trimmed)) {
            const textSource = matchingMsg?.text ?? conv.title;
            hits.push({
              key: `conv-${conv.id}`,
              kind: 'message',
              project,
              title: conv.title,
              subtitle: `${PLATFORM_LABELS[conv.platform]} • ${conv.messageCount} msgs`,
              snippet: textSource.replace(/\s+/g, ' ').slice(0, 140),
            });
          }
        }

        for (const file of files) {
          if (
            file.name.toLowerCase().includes(trimmed) ||
            file.content.toLowerCase().includes(trimmed)
          ) {
            hits.push({
              key: `file-${file.id}`,
              kind: 'file',
              project,
              title: file.name,
              subtitle: `File • ${file.source}`,
              snippet: file.content.replace(/\s+/g, ' ').slice(0, 140),
            });
          }
        }
      }

      setResults(hits);
      setHasSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Global search failed.');
    } finally {
      setIsSearching(false);
    }
  }

  return (
    <section className="card" aria-label="Search across all projects">
      <div className="form-header">
        <div>
          <h2>Search all projects</h2>
          <p className="subtitle">Find any conversation or saved file across your local library</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
          Back to project
        </button>
      </div>

      <div className="field">
        <label htmlFor="global-search-input">Search keyword</label>
        <input
          id="global-search-input"
          type="search"
          placeholder="Search ESP32, wiring, IndexedDB, architecture.md..."
          value={query}
          onChange={(e) => void handleSearch(e.target.value)}
        />
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {isSearching ? (
        <p className="field-hint">Searching all local projects...</p>
      ) : hasSearched && results.length === 0 ? (
        <div className="empty-inline">No matches found across your saved projects.</div>
      ) : results.length > 0 ? (
        <ul className="files-list" style={{ marginTop: 12 }}>
          {results.map((hit) => (
            <li key={hit.key} className="file-card">
              <div className="file-card-header">
                <div className="file-card-title-row">
                  <strong>{hit.title}</strong>
                  <span className="platform-badge">{hit.project.name}</span>
                  <span className="badge">{hit.subtitle}</span>
                </div>
                <p className="field-hint" style={{ margin: 0 }}>
                  {hit.snippet}
                </p>
              </div>
              <div className="file-card-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onSelectProject(hit.project.id)}
                >
                  Open project
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
