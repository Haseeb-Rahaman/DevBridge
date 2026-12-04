import { describe, expect, it } from 'vitest';
import {
  ProjectFileValidationError,
  buildProjectFileRecord,
  extractNamedFilesFromMessages,
} from './projectFile';

describe('ProjectFile domain model and extraction', () => {
  it('validates inputs, computes hashes, detects unchanged vs updated files', async () => {
    const first = await buildProjectFileRecord({
      id: 'file-1',
      projectId: 'proj-iot',
      name: 'firmware/NetPulse.ino',
      content: 'void setup() {}\r\nvoid loop() {}\r\n',
      source: 'claude',
      sourceLabel: 'Claude Artifact',
      now: '2026-12-04T10:00:00.000Z',
    });

    expect(first.outcome).toBe('created');
    expect(first.file.name).toBe('NetPulse.ino');
    expect(first.file.mimeType).toBe('text/x-c');
    expect(first.file.content).toBe('void setup() {}\nvoid loop() {}\n');

    const same = await buildProjectFileRecord(
      {
        projectId: 'proj-iot',
        name: 'NetPulse.ino',
        content: 'void setup() {}\nvoid loop() {}\n',
        source: 'claude',
        now: '2026-12-04T10:05:00.000Z',
      },
      first.file,
    );
    expect(same.outcome).toBe('unchanged');

    const updated = await buildProjectFileRecord(
      {
        projectId: 'proj-iot',
        name: 'NetPulse.ino',
        content: 'void setup() { Serial.begin(115200); }\nvoid loop() {}\n',
        source: 'chatgpt',
        now: '2026-12-04T10:10:00.000Z',
      },
      first.file,
    );
    expect(updated.outcome).toBe('updated');
    expect(updated.file.id).toBe('file-1');
    expect(updated.file.source).toBe('chatgpt');

    await expect(
      buildProjectFileRecord({
        projectId: 'proj-iot',
        name: '   ',
        content: 'hello',
        source: 'upload',
      }),
    ).rejects.toThrow(ProjectFileValidationError);
  });

  it('extracts explicitly named code blocks without turning unnamed snippets into files', () => {
    const files = extractNamedFilesFromMessages(
      [
        {
          role: 'assistant',
          text: [
            'Save this in `config.h`:',
            '```cpp',
            '#pragma once',
            '#define WIFI_SSID "NetPulse-Setup"',
            '#define TFT_CS 16',
            '```',
            'Also run:',
            '```bash',
            'git status && echo "just a snippet"',
            '```',
            '```python',
            '# file: sensor_reader.py',
            'def read_soil():',
            '    return 42',
            '```',
          ].join('\n'),
        },
      ],
      'ChatGPT code block',
    );

    expect(files.map((f) => f.name)).toEqual(['config.h', 'sensor_reader.py']);
    expect(files[0]?.content).toContain('#define WIFI_SSID');
    expect(files[1]?.mimeType).toBe('text/x-python');
  });

  it('stores validated PNG/PDF binary files via data_url and rejects unsafe HTML data URLs', async () => {
    const pngRes = await buildProjectFileRecord({
      projectId: 'proj-iot',
      name: 'logo.png',
      mimeType: 'image/png',
      encoding: 'data_url',
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      content: 'logo preview',
      source: 'upload',
    });
    expect(pngRes.outcome).toBe('created');
    expect(pngRes.file.encoding).toBe('data_url');
    expect(pngRes.file.sizeBytes).toBe(9);

    await expect(
      buildProjectFileRecord({
        projectId: 'proj-iot',
        name: 'evil.html',
        encoding: 'data_url',
        dataUrl: 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
        content: 'evil',
        source: 'upload',
      }),
    ).rejects.toThrow(ProjectFileValidationError);
  });
});
