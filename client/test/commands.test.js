import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HELP, parseCommand, textTable } from '../src/commands.js';

test('a bare ticker opens it, with optional chart settings', () => {
  assert.deepEqual(parseCommand(' aapl '), { type: 'open', ticker: 'AAPL' });
  assert.deepEqual(parseCommand('brk-b 5y adj'), { type: 'open', ticker: 'BRK.B', range: '5Y', field: 'adjClose', tab: 'overview' });
  assert.equal(parseCommand('AAPL 9Y').type, 'error');
  assert.equal(parseCommand(''), null);
});

test('RES opens the research tab', () => {
  assert.deepEqual(parseCommand('res aapl'), { type: 'open', ticker: 'AAPL', tab: 'research' });
  assert.equal(parseCommand('res').type, 'error');
  assert.equal(parseCommand('res aapl msft').type, 'error');
});

test('index names and list switching', () => {
  assert.equal(parseCommand('spx').ticker, '^SPX');
  assert.equal(parseCommand('djia 5y').ticker, '^DJI');
  assert.deepEqual(parseCommand('ret aapl nasdaq').tickers, ['AAPL', '^IXIC']);
  assert.deepEqual(parseCommand('market'), { type: 'list', list: 'market' });
});

test('preferred share symbols keep their case', () => {
  assert.equal(parseCommand('BACpL').ticker, 'BACpL');
  assert.deepEqual(parseCommand('Quote BACpL aapl').tickers, ['BACpL', 'AAPL']);
  assert.equal(parseCommand('Aapl').ticker, 'AAPL');
  assert.equal(parseCommand('Spy').ticker, 'SPY'); // keyboards capitalize the first letter
});

test('OPEN reaches tickers that are also command words', () => {
  assert.deepEqual(parseCommand('open open'), { type: 'open', ticker: 'OPEN' });
});

test('list commands accept spaces or commas and drop repeats', () => {
  assert.deepEqual(parseCommand('add aapl,msft AAPL'), { type: 'add', tickers: ['AAPL', 'MSFT'] });
  assert.equal(parseCommand('rm').type, 'error');
  assert.deepEqual(parseCommand('quote'), { type: 'quote', tickers: [] });
  assert.equal(parseCommand('ret A B C D E F G').type, 'error');
});

test('sort, move and find', () => {
  assert.deepEqual(parseCommand('sort pe'), { type: 'sort', id: 'pe', descending: true });
  assert.deepEqual(parseCommand('sort name'), { type: 'sort', id: 'name', descending: false });
  assert.equal(parseCommand('sort constructor').type, 'error');
  assert.deepEqual(parseCommand('move spy 1'), { type: 'move', tickers: ['SPY'], position: 1 });
  assert.equal(parseCommand('move spy 0').type, 'error');
  assert.deepEqual(parseCommand('find Johnson & Johnson'), { type: 'find', query: 'Johnson & Johnson' });
});

test('every example in HELP is a valid command', () => {
  for (const [example] of HELP) assert.notEqual(parseCommand(example).type, 'error', example);
});

test('text tables line up', () => {
  assert.equal(textTable([['T', 'P'], ['AAPL', '1.00']]), 'T        P\nAAPL  1.00');
});
