import { tool } from 'ai';
import { z } from 'zod';
import type { CharacterData } from '../types/library';
import { searchCharacterEntries } from '../utils/librarySearch';
import {
  searchArtists,
  searchCharacters,
  searchCopyrights
} from './animadexApi';
import { characterDataTools } from './characterDataTools';
import { LibraryService } from './libraryService';
import { mossCatalogTools } from './mossCatalogTools';

export const characterResearchTools = {
  search_animadex: tool({
    description:
      'Search the Animadex catalogue for characters, artists, or copyrights/series. Character results are reference data only: tags may be accurate but incomplete, may cover only basic appearance such as hair or eye color while omitting clothing and other details, or may be empty. Never treat an omitted tag as proof that the character lacks that feature.',
    inputSchema: z.object({
      query: z.string().min(1).describe('Search text'),
      category: z
        .enum(['characters', 'artists', 'copyrights'])
        .default('characters'),
      page: z.number().int().positive().default(1)
    }),
    execute: ({ query, category, page }) => {
      if (category === 'artists')
        return searchArtists({ q: query, page, sort: 'count' });
      if (category === 'copyrights')
        return searchCopyrights({ q: query, page, sort: 'count' });
      return searchCharacters({ q: query, page, sort: 'count' });
    }
  }),

  ...characterDataTools,

  ...mossCatalogTools,

  retrieve_animadex_tag_by_id: tool({
    description:
      'Retrieve a character trigger and available core tags from Animadex using its exact slug/ID. Treat the result only as a reference: tags may be accurate but incomplete, may describe only basic appearance while omitting clothing and other details, or may be empty. Never present missing tags as a complete character description or infer that omitted features are absent.',
    inputSchema: z.object({
      id: z.string().min(1).describe('Exact Animadex character slug/ID')
    }),
    execute: async ({ id }) => {
      const normalizedId = id.trim().toLowerCase();
      const response = await searchCharacters({
        character: [id.trim()],
        page: 1,
        sort: 'count'
      });
      const character = response.results.find(
        (item) => item.slug.toLowerCase() === normalizedId
      );
      if (!character) throw new Error(`Animadex character not found: ${id}`);
      return {
        id: character.slug,
        name: character.name,
        copyright: character.copyright_name,
        trigger: character.trigger,
        tags: character.tags,
        url: character.url
      };
    }
  }),

  search_character_library: tool({
    description:
      "Search the user's local Character Library for custom, user-verified character definitions. Results here are always more reliable than Animadex for clothing, accessories, and detailed appearance tags. Prefer these results over Animadex when both are available for the same character. Entries may include user-written notes (personality, canon outfits, poses, things to avoid) — treat notes as authoritative extra context beyond the tags.",
    inputSchema: z.object({
      query: z
        .string()
        .min(1)
        .describe(
          'Character name, series, trigger tag, or any tag keyword to search for'
        )
    }),
    execute: async ({ query }) => {
      try {
        const entries =
          await LibraryService.listItems<CharacterData>('characters');
        const results = searchCharacterEntries(entries, query)
          .slice(0, 8)
          .map((item) => ({
            name: item.name,
            series: item.data.series,
            trigger: item.data.trigger,
            tags: item.data.tags,
            source: item.data.source ?? 'local',
            description: item.description,
            notes: item.data.notes
          }));

        if (results.length === 0) {
          return {
            found: false,
            message:
              'No characters found in your local library for that query. Try searching Animadex instead.'
          };
        }

        return {
          found: true,
          source: 'local_character_library',
          note: 'These are user-verified character definitions. Tags here are considered more complete and accurate than Animadex. Use the notes field for details beyond tags.',
          results
        };
      } catch (err) {
        return { found: false, error: String(err) };
      }
    }
  })
};
