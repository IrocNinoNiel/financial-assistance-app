process.env.SECRET_KEY = process.env.SECRET_KEY || 'test-secret';

import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import ResponseHandler from '../response/response';
import { uuidToBinary } from '../utils';

const { __mockPrisma: db } = require('@prisma/client');
const app = require('../app').default;
const { signToken } = require('../authentication/token');
const { documentUrl, requireSignedLink } = require('../file/signedLink');

const USER_ID = '11111111-2222-4333-8444-555555555555';
const OTHER_ID = '22222222-3333-4444-8555-666666666666';
const user = { id: uuidToBinary(USER_ID), username: 'ana', password: 'hash-1' };
const get = (url: string, token = signToken(user)) => request(app).get(`/api/v1${url}`).set('Authorization', `Bearer ${token}`);
const signedInAs = (role: string) => db.user.findUnique.mockResolvedValue({ password: 'hash-1', role: { name: role } });
const strands = '/students/academic-strands';

beforeEach(() => jest.clearAllMocks());

describe('sessions', () => {
  it('accepts an active account, and refuses it once deleted', async () => {
    signedInAs('Student');
    expect((await get(strands)).status).toBe(200);
    expect(db.user.findUnique.mock.calls[0][0].where).toMatchObject({ record_status: true });
    db.user.findUnique.mockResolvedValue(null);
    expect((await get(strands)).status).toBe(400);
  });

  it('refuses a token made before the password changed', async () => {
    db.user.findUnique.mockResolvedValue({ password: 'hash-2', role: { name: 'Student' } });
    expect((await get(strands)).status).toBe(400);
  });

  it('refuses a token without a usable user ID', async () => {
    signedInAs('Student');
    for (const claims of [{}, { userId: 5 }]) {
      expect((await get(strands, jwt.sign(claims, process.env.SECRET_KEY as string, { expiresIn: '1h' }))).status).toBe(400);
    }
  });
});

describe('roles', () => {
  it.each([['get', '/users'], ['get', `/users/${OTHER_ID}`], ['delete', `/users/${OTHER_ID}`], ['post', '/schools'], ['post', '/academic-years'], ['post', '/auth/register'], ['get', '/students']])(
    'refuses a student: %s %s', async (method, url) => {
      signedInAs('Student');
      const res = await (request(app) as any)[method](`/api/v1${url}`).set('Authorization', `Bearer ${signToken(user)}`);
      expect(res.status).toBe(400);
      expect(db.user.update).not.toHaveBeenCalled();
    });
});

describe('document links', () => {
  const docs = express().use('/uploads/docs', requireSignedLink, (_req, res) => { res.end('document'); });
  const name = "1700-my form (1) O'Brien.pdf";

  it('opens through its own link only', async () => {
    const url = documentUrl(name);
    expect((await request(docs).get(url)).text).toBe('document');
    expect((await request(docs).get(url.split('?')[0])).status).toBe(400);
    expect((await request(docs).get(url.replace('my%20form', 'other'))).status).toBe(400);
  });

  it('stops working after 8 hours', async () => {
    const url = documentUrl(name);
    const later = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 8 * 3600 * 1000 + 1000);
    expect((await request(docs).get(url)).status).toBe(400);
    later.mockRestore();
  });
});

describe('database errors', () => {
  const sent = (details: any) => {
    const res: any = { status: () => res, send: (body: any) => { res.body = body; return res; } };
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    ResponseHandler.invalidRequest({} as any, res, details);
    return JSON.stringify(res.body);
  };
  const raw = 'Invalid `prisma.user.findFirst()` invocation in E:\\app\\user.ts';

  it('are replaced wherever they appear, and other messages are kept', () => {
    for (const details of [raw, { message: raw }, { errors: [{ msg: raw, path: 'name' }] }]) expect(sent(details)).not.toMatch(/prisma|user\.ts/);
    expect(sent({ errors: [{ msg: raw, path: 'name' }, { msg: 'Name is required' }] })).toContain('Name is required');
    expect(sent('School not found')).toContain('School not found');
  });
});
