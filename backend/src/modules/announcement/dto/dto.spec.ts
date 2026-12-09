import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateAnnouncementDto } from './create-announcement.dto.js';
import { UpdateAnnouncementDto } from './update-announcement.dto.js';

describe('Announcement DTO validation', () => {
  it('trims title before validating length', async () => {
    const dto = plainToInstance(CreateAnnouncementDto, {
      title: `  ${'a'.repeat(255)}  `,
      content: '<p>Tin mới</p>',
    });
    expect(await validate(dto)).toEqual([]);
    expect(dto.title).toHaveLength(255);
  });

  it.each([undefined, null, '', '   ', 42, 'a'.repeat(256)])(
    'rejects invalid title %s',
    async (title) => {
      expect(
        await validate(
          plainToInstance(CreateAnnouncementDto, { title, content: 'Tin mới' }),
        ),
      ).not.toEqual([]);
    },
  );

  it.each([undefined, null, '', 42])(
    'rejects invalid content %s',
    async (content) => {
      expect(
        await validate(
          plainToInstance(CreateAnnouncementDto, { title: 'Tin mới', content }),
        ),
      ).not.toEqual([]);
    },
  );

  it('allows omitted update fields but rejects null and empty values', async () => {
    expect(await validate(plainToInstance(UpdateAnnouncementDto, {}))).toEqual(
      [],
    );
    for (const input of [
      { title: null },
      { content: null },
      { title: '  ' },
      { content: '' },
      { title: 'a'.repeat(256) },
    ]) {
      expect(
        await validate(plainToInstance(UpdateAnnouncementDto, input)),
      ).not.toEqual([]);
    }
  });
});
