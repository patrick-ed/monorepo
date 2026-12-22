import { TestBed } from '@angular/core/testing';
import { GenreLink } from '../../../core/d3/interfaces';
import { ArtistDetails } from '../../../core/models/spotify.model';
import { TrackProcessing } from './track-processing';

function makeArtist(id: string, genres: string[]): ArtistDetails {
  return {
    id,
    name: `Artist ${id}`,
    href: `https://api.spotify.com/v1/artists/${id}`,
    external_urls: { spotify: `https://open.spotify.com/artist/${id}` },
    uri: `spotify:artist:${id}`,
    type: 'artist',
    genres,
    popularity: 50,
    followers: { total: 1000 },
    images: [],
  };
}

function sortLinks(links: GenreLink[]): GenreLink[] {
  return [...links].sort((a, b) =>
    a.source === b.source
      ? a.target.localeCompare(b.target)
      : a.source.localeCompare(b.source)
  );
}

describe('TrackProcessing', () => {
  let service: TrackProcessing;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(TrackProcessing);
  });

  describe('connectNodes', () => {
    it('returns an empty array for 0 genres without recursing', () => {
      const links = service.connectNodes([], []);
      expect(links).toEqual([]);
      expect(links.length).toBe(0);
    });

    it('returns an empty array for 1 genre without recursing', () => {
      const links = service.connectNodes([], ['indie rock']);
      expect(links).toEqual([]);
      expect(links.length).toBe(0);
    });

    it('returns exact n(n-1)/2 = 1 edge for 2 distinct genres', () => {
      const links = service.connectNodes([], ['rock', 'pop']);
      expect(links.length).toBe(1);
      expect(links).toEqual([
        { source: 'pop', target: 'rock', lineWeight: 1 },
      ]);
    });

    it('returns exact n(n-1)/2 = 3 edges for 3 distinct genres', () => {
      const links = service.connectNodes([], ['rock', 'pop', 'jazz']);
      expect(links.length).toBe(3);
      expect(sortLinks(links)).toEqual([
        { source: 'jazz', target: 'pop', lineWeight: 1 },
        { source: 'jazz', target: 'rock', lineWeight: 1 },
        { source: 'pop', target: 'rock', lineWeight: 1 },
      ]);
    });

    it('returns exact n(n-1)/2 = 10 edges for 5 distinct genres', () => {
      const genres = ['g1', 'g2', 'g3', 'g4', 'g5'];
      const links = service.connectNodes([], genres);
      const expectedPairs: GenreLink[] = [];
      for (let i = 0; i < genres.length - 1; i++) {
        for (let j = i + 1; j < genres.length; j++) {
          expectedPairs.push({ source: genres[i], target: genres[j], lineWeight: 1 });
        }
      }

      expect(links.length).toBe((5 * 4) / 2);
      expect(sortLinks(links)).toEqual(sortLinks(expectedPairs));
    });

    it('deduplicates duplicate genres within a single artist without self-loops or double-counting', () => {
      const links = service.connectNodes([], ['rock', 'rock', 'pop']);
      expect(links.length).toBe(1);
      expect(links).toEqual([
        { source: 'pop', target: 'rock', lineWeight: 1 },
      ]);
      expect(links.every((link) => link.source !== link.target)).toBeTrue();

      const onlyDuplicate = service.connectNodes([], ['rock', 'rock']);
      expect(onlyDuplicate).toEqual([]);
    });

    it('preserves initial links without mutating initialLinks or genreGroup', () => {
      const initialLinks: GenreLink[] = [
        { source: 'ambient', target: 'drone', lineWeight: 1 },
      ];
      const genreGroup = ['rock', 'pop'];

      const result = service.connectNodes(initialLinks, genreGroup);

      expect(result.length).toBe(2);
      expect(initialLinks).toEqual([
        { source: 'ambient', target: 'drone', lineWeight: 1 },
      ]);
      expect(genreGroup).toEqual(['rock', 'pop']);
    });
  });

  describe('prepareGenreData', () => {
    it('handles 0, 1, 2, 3, and 5 distinct genres with exact n(n-1)/2 edge counts', () => {
      const cases: Array<{ input: string[][]; expectedNodes: number; expectedLinks: number }> = [
        { input: [], expectedNodes: 0, expectedLinks: 0 },
        { input: [[]], expectedNodes: 0, expectedLinks: 0 },
        { input: [['rock']], expectedNodes: 1, expectedLinks: 0 },
        { input: [['rock', 'pop']], expectedNodes: 2, expectedLinks: 1 },
        { input: [['rock', 'pop', 'jazz']], expectedNodes: 3, expectedLinks: 3 },
        { input: [['a', 'b', 'c', 'd', 'e']], expectedNodes: 5, expectedLinks: 10 },
      ];

      for (const testCase of cases) {
        const graph = service.prepareGenreData(testCase.input);
        expect(graph.nodes.length).toBe(testCase.expectedNodes);
        expect(graph.links.length).toBe(testCase.expectedLinks);
        expect(graph.links.every((link) => link.source !== link.target)).toBeTrue();
      }
    });

    it('produces expected pairs for 3 and 5 distinct genres', () => {
      const graph3 = service.prepareGenreData([['rock', 'pop', 'jazz']]);
      expect(sortLinks(graph3.links)).toEqual([
        { source: 'jazz', target: 'pop', lineWeight: 1 },
        { source: 'jazz', target: 'rock', lineWeight: 1 },
        { source: 'pop', target: 'rock', lineWeight: 1 },
      ]);

      const genres5 = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'];
      const graph5 = service.prepareGenreData([genres5]);
      const expected5: GenreLink[] = [];
      for (let i = 0; i < genres5.length - 1; i++) {
        for (let j = i + 1; j < genres5.length; j++) {
          const [source, target] =
            genres5[i] < genres5[j] ? [genres5[i], genres5[j]] : [genres5[j], genres5[i]];
          expected5.push({ source, target, lineWeight: 1 });
        }
      }
      expect(graph5.links.length).toBe(10);
      expect(sortLinks(graph5.links)).toEqual(sortLinks(expected5));
    });

    it('deduplicates repeated genres inside one artist group in prepareGenreData', () => {
      const graph = service.prepareGenreData([['rock', 'rock', 'pop']]);
      expect(graph.nodes.map((n) => n.id).sort()).toEqual(['pop', 'rock']);
      expect(graph.links).toEqual([
        { source: 'pop', target: 'rock', lineWeight: 1 },
      ]);
    });
  });

  describe('linkGenres undirected deduplication and weighting', () => {
    it('merges repeated pairs across artists including reversed order into one weighted link', () => {
      const links = service.linkGenres([
        ['A', 'B'],
        ['B', 'A'],
      ]);

      expect(links).toEqual([
        { source: 'A', target: 'B', lineWeight: 2 },
      ]);
    });

    it('aggregates lineWeight accurately across multiple overlapping artists', () => {
      const graph = service.prepareGenreData([
        ['A', 'B', 'C'],
        ['B', 'A'],
        ['C', 'B', 'D'],
      ]);

      expect(graph.nodes.map((n) => n.id).sort()).toEqual(['A', 'B', 'C', 'D']);
      expect(sortLinks(graph.links)).toEqual([
        { source: 'A', target: 'B', lineWeight: 2 },
        { source: 'A', target: 'C', lineWeight: 1 },
        { source: 'B', target: 'C', lineWeight: 2 },
        { source: 'B', target: 'D', lineWeight: 1 },
        { source: 'C', target: 'D', lineWeight: 1 },
      ]);
    });

    it('does not inflate lineWeight when an artist lists duplicate genres', () => {
      const links = service.linkGenres([
        ['rock', 'rock', 'pop'],
        ['pop', 'rock'],
      ]);

      expect(links).toEqual([
        { source: 'pop', target: 'rock', lineWeight: 2 },
      ]);
    });

    it('handles genre names containing punctuation cleanly when keying pairs', () => {
      const links = service.linkGenres([
        ['hip-hop', 'r&b'],
        ['r&b', 'hip-hop'],
      ]);

      expect(links).toEqual([
        { source: 'hip-hop', target: 'r&b', lineWeight: 2 },
      ]);
    });
  });

  describe('condenseGenres and input immutability', () => {
    it('handles missing or null artist.genres safely and filters out 0/1-genre artists', () => {
      const artists = [
        makeArtist('1', ['indie rock', 'dream pop']),
        makeArtist('2', ['solo genre']),
        makeArtist('3', []),
        { ...makeArtist('4', []), genres: null as unknown as string[] },
        { ...makeArtist('5', []), genres: undefined as unknown as string[] },
        null as unknown as ArtistDetails,
      ];

      const condensed = service.condenseGenres(artists);
      expect(condensed).toEqual([['indie rock', 'dream pop']]);
    });

    it('does not share mutable arrays between artist.genres and condenseGenres output', () => {
      const artist = makeArtist('1', ['indie rock', 'dream pop', 'shoegaze']);
      const condensed = service.condenseGenres([artist]);

      expect(condensed[0]).not.toBe(artist.genres);
      condensed[0].push('mutated');
      expect(artist.genres).toEqual(['indie rock', 'dream pop', 'shoegaze']);
    });

    it('keeps original artist genres and genreGroups strictly unchanged after condenseGenres + prepareGenreData', () => {
      const artist1Genres = ['indie rock', 'dream pop', 'shoegaze'];
      const artist2Genres = ['dream pop', 'indie rock'];
      const artist3Genres = ['ambient'];

      const artists = [
        makeArtist('1', artist1Genres),
        makeArtist('2', artist2Genres),
        makeArtist('3', artist3Genres),
      ];

      const genreGroups = service.condenseGenres(artists);
      const genreGroupsSnapshot = genreGroups.map((group) => [...group]);

      // Freeze arrays to assert strict non-mutation during graph preparation
      genreGroups.forEach((group) => Object.freeze(group));
      Object.freeze(genreGroups);

      const graph = service.prepareGenreData(genreGroups);

      expect(artists[0].genres).toEqual(['indie rock', 'dream pop', 'shoegaze']);
      expect(artists[1].genres).toEqual(['dream pop', 'indie rock']);
      expect(artists[2].genres).toEqual(['ambient']);
      expect(genreGroups).toEqual(genreGroupsSnapshot);
      expect(graph.links.length).toBe(3);
      expect(
        sortLinks(graph.links).find(
          (l) => l.source === 'dream pop' && l.target === 'indie rock'
        )?.lineWeight
      ).toBe(2);
    });
  });
});
