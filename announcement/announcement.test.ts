// Ensure a deterministic JWT secret BEFORE the app is required (require, not
// import, so this runs before app.ts calls dotenv.config()).
process.env.SECRET_KEY = process.env.SECRET_KEY || 'test-secret';

import request from 'supertest';
import jwt from 'jsonwebtoken';
const app = require('../app').default;

const { __mockPrisma } = require('@prisma/client');

const USER_ID = '11111111-2222-3333-4444-555555555555';
const token = jwt.sign({ email: 'user@example.com', userId: USER_ID }, process.env.SECRET_KEY as string, { expiresIn: '1h' });
const getList = (query = '') =>
  request(app).get(`/api/v1/announcements${query}`).set('Authorization', `Bearer ${token}`);

const bin = (n: number) => Buffer.alloc(16, n);
const asRole = (role: string) =>
  __mockPrisma.user.findUnique.mockResolvedValue({ role: { name: role } });
const whereOfLastQuery = () => __mockPrisma.announcement.findMany.mock.calls[0][0].where;

beforeEach(() => {
  jest.clearAllMocks();
  __mockPrisma.announcement.findMany.mockResolvedValue([]);
  __mockPrisma.student.findFirst.mockResolvedValue(null);
});

describe('GET /api/v1/announcements — student visibility', () => {
  it('matches the student permanent OR current municipality, plus untargeted announcements', async () => {
    asRole('student');
    __mockPrisma.student.findFirst.mockResolvedValue({ permanent_citymun_id: 101, current_citymun_id: 202 });

    const res = await getList();

    expect(res.status).toBe(200);
    expect(whereOfLastQuery().AND).toEqual([{
      OR: [
        { locations: { none: {} } },
        { locations: { some: { citymun_id: { in: [101, 202] } } } },
      ],
    }]);
  });

  it('uses the permanent municipality when the current one is empty', async () => {
    asRole('student');
    __mockPrisma.student.findFirst.mockResolvedValue({ permanent_citymun_id: 101, current_citymun_id: null });

    await getList();

    expect(whereOfLastQuery().AND[0].OR[1]).toEqual({ locations: { some: { citymun_id: { in: [101] } } } });
  });

  it('shows only untargeted announcements to a student with no municipality on file', async () => {
    asRole('student');
    __mockPrisma.student.findFirst.mockResolvedValue({ permanent_citymun_id: null, current_citymun_id: null });

    await getList();

    expect(whereOfLastQuery().AND).toEqual([{ OR: [{ locations: { none: {} } }] }]);
  });

  it('ignores mine=true and cityMunId sent by a student', async () => {
    asRole('student');
    __mockPrisma.student.findFirst.mockResolvedValue({ permanent_citymun_id: 101, current_citymun_id: 101 });

    await getList('?mine=true&cityMunId=999');

    const where = whereOfLastQuery();
    expect(where.created_by).toBeUndefined();
    expect(where.AND[0].OR[1]).toEqual({ locations: { some: { citymun_id: { in: [101] } } } });
  });
});

describe('GET /api/v1/announcements — coordinator behaviour unchanged', () => {
  it('still honours mine=true and does not look up a student record', async () => {
    asRole('financial assistance coordinator');

    await getList('?mine=true');

    expect(whereOfLastQuery().created_by).toBeDefined();
    expect(__mockPrisma.student.findFirst).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/announcements — list payload', () => {
  it('returns attached files and the linked sponsorship', async () => {
    asRole('financial assistance coordinator');
    __mockPrisma.announcement.findMany.mockResolvedValue([{
      id: bin(1),
      title: 'Call for applications',
      content: 'Body',
      caption: 'Apply now',
      sponsorship_id: bin(2),
      created_at: new Date('2026-12-01'),
      files: [{ id: bin(3), file_name: 'photo.jpg', path: 'uploads/photo.jpg', mime_type: 'image/jpeg' }],
      sponsorship: { id: bin(2), name: 'CEPALCO Scholarship', batch_number: 2 },
    }]);

    const res = await getList();
    const item = res.body.data[0];

    expect(item.files).toEqual([
      expect.objectContaining({ fileName: 'photo.jpg', path: 'uploads/photo.jpg', mimeType: 'image/jpeg' }),
    ]);
    expect(item.sponsorship).toEqual(expect.objectContaining({ name: 'CEPALCO Scholarship', batchNumber: 2 }));
  });

  it('handles an announcement with no sponsorship', async () => {
    asRole('financial assistance coordinator');
    __mockPrisma.announcement.findMany.mockResolvedValue([{
      id: bin(1), title: 't', content: 'c', caption: 'c', sponsorship_id: null,
      created_at: null, files: [], sponsorship: null,
    }]);

    const res = await getList();

    expect(res.status).toBe(200);
    expect(res.body.data[0].sponsorshipId).toBeNull();
    expect(res.body.data[0].sponsorship).toBeNull();
  });
});
