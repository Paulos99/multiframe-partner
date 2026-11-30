import assert from 'node:assert/strict';
import test from 'node:test';
import { clientOfferStage, suggestNextStatus } from '../../../../packages/shared/offerLink.js';
import {
  canCreateOfferLink,
  canDisableOfferLink,
  canMoveOfferProject,
  formatOfferWhen,
  isOfferLinkHash,
  offerLinkUrl,
  parseOfferLinkHash,
} from './offerLink.ts';

const TOKEN = 'Abcdefghijklmnopqrstuvwxyz012345';

test('адрес предложения: токен берётся из #/k/<токен>', () => {
  assert.equal(TOKEN.length, 32);
  assert.equal(parseOfferLinkHash(`#/k/${TOKEN}`), TOKEN);
  assert.equal(parseOfferLinkHash(`#k/${TOKEN}`), TOKEN);
  assert.equal(parseOfferLinkHash(`k/${TOKEN}`), TOKEN);
});

test('адрес предложения не путается со ссылкой на комнату', () => {
  assert.equal(parseOfferLinkHash(`#/r/${TOKEN}`), null);
  assert.equal(parseOfferLinkHash('#/k/abc'), null);
  assert.equal(parseOfferLinkHash(`#/k/${TOKEN}/extra`), null);
  assert.equal(isOfferLinkHash('#/k/abc'), true);
  assert.equal(isOfferLinkHash(`#/r/${TOKEN}`), false);
  assert.equal(isOfferLinkHash(''), false);
});

test('ссылка на предложение собирается из адреса сайта и токена', () => {
  assert.equal(offerLinkUrl(TOKEN, 'https://example.test'), `https://example.test/#/k/${TOKEN}`);
});

test('права ссылки на предложение совпадают с правами кабинета', () => {
  for (const role of ['owner', 'sales', 'measurer'] as const) assert.equal(canCreateOfferLink(role), true);
  assert.equal(canCreateOfferLink('crew'), false);
  assert.equal(canDisableOfferLink('measurer'), false);
  assert.equal(canDisableOfferLink('owner'), true);
  assert.equal(canMoveOfferProject('sales'), true);
  assert.equal(canMoveOfferProject('crew'), false);
});

test('согласие на предложение: клиент видит договор, кабинет предлагает следующий этап', () => {
  assert.equal(clientOfferStage('proposal', 'accepted'), 'contract');
  assert.equal(suggestNextStatus('proposal', 'accepted'), 'install');
  assert.equal(suggestNextStatus('install', 'accepted'), null);
});

test('дата открытия читается по-русски, пустая дата не ломает строку', () => {
  assert.equal(formatOfferWhen(''), '');
  assert.equal(formatOfferWhen('не дата'), '');
  const text = formatOfferWhen('2026-11-30T11:20:00.000Z');
  assert.match(text, /30/);
  assert.match(text, /ноябр/i);
});
