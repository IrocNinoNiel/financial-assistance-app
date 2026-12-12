import fs from 'fs';
import path from 'path';
import request from 'supertest';
import app from '../app';

const { __mockPrisma } = require('@prisma/client');

const RESOURCE_ID = '11111111-2222-3333-4444-555555555555';
const FIXTURE_DIR = path.join('uploads', 'e2e-tmp');
const FIXTURE_PATH = path.join(FIXTURE_DIR, 'resources-test-form.pdf');

const storedResource = (file_path: string) => ({
  id: Buffer.alloc(16, 1),
  title: 'Appeal for Reconsideration',
  file_name: 'appeal-form.pdf',
  file_path,
  file_type: 'application/pdf',
  record_status: true,
});

beforeAll(() => {
  fs.mkdirSync(FIXTURE_DIR, { recursive: true });
  fs.writeFileSync(FIXTURE_PATH, '%PDF-1.4 test');
});

afterAll(() => {
  fs.rmSync(FIXTURE_PATH, { force: true });
});

beforeEach(() => {
  jest.clearAllMocks();
  __mockPrisma.resource.update.mockResolvedValue({});
});

describe('GET /api/v1/resources/:id/view', () => {
  it('serves the file inline without a login and without counting a download', async () => {
    __mockPrisma.resource.findUnique.mockResolvedValue(storedResource(FIXTURE_PATH));

    const res = await request(app).get(`/api/v1/resources/${RESOURCE_ID}/view`);

    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^inline/);
    expect(__mockPrisma.resource.update).not.toHaveBeenCalled();
  });

  it('refuses a stored path outside the uploads folder', async () => {
    __mockPrisma.resource.findUnique.mockResolvedValue(storedResource('package.json'));

    const res = await request(app).get(`/api/v1/resources/${RESOURCE_ID}/view`);

    expect(res.status).toBe(400);
    expect(res.headers['content-disposition']).toBeUndefined();
  });
});

describe('GET /api/v1/resources/:id/download', () => {
  it('serves the file as an attachment without a login and counts the download', async () => {
    __mockPrisma.resource.findUnique.mockResolvedValue(storedResource(FIXTURE_PATH));

    const res = await request(app).get(`/api/v1/resources/${RESOURCE_ID}/download`);

    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="appeal-form.pdf"/);
    expect(__mockPrisma.resource.update).toHaveBeenCalledTimes(1);
  });

  it('refuses a path that escapes the uploads folder', async () => {
    __mockPrisma.resource.findUnique.mockResolvedValue(storedResource('uploads/../package.json'));

    const res = await request(app).get(`/api/v1/resources/${RESOURCE_ID}/download`);

    expect(res.status).toBe(400);
  });
});
