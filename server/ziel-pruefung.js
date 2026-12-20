'use strict';

/**
 * Schutz fuer serverseitige Abrufe (Icon-Suche): Ziele im Heimnetz sind erlaubt
 * (Kernfunktion eines Homelab-Dashboards), gesperrt sind aber Adressen, die den
 * Container selbst oder Cloud-/Link-lokale Dienste betreffen: Loopback,
 * Link-lokal (u. a. 169.254.169.254), "unspecified", Multicast und Broadcast.
 * Die Pruefung laeuft beim Verbindungsaufbau (lookup), damit DNS-Rebinding
 * und Weiterleitungen sie nicht umgehen.
 */

const dns = require('dns');
const net = require('net');
const network = require('./network');

const GESPERRT = network.parseCidrList(
  [
    '0.0.0.0/8',
    '127.0.0.0/8',
    '169.254.0.0/16',
    '224.0.0.0/4',
    '240.0.0.0/4',
    '::/128',
    '::1/128',
    'fe80::/10',
    'ff00::/8',
  ].join(',')
);

/** IPv4-gemappte IPv6-Adresse in Hex-Schreibweise (::ffff:7f00:1) auf IPv4 zurueckfuehren. */
function entmappe(addr) {
  const m = addr.match(/^(?:0{0,4}:){0,5}:?ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (!m) return addr;
  const a = parseInt(m[1], 16);
  const b = parseInt(m[2], 16);
  return [a >> 8, a & 255, b >> 8, b & 255].join('.');
}

function istGesperrt(ip) {
  const addr = entmappe(network.normalizeIp(ip));
  if (!net.isIP(addr)) return true;
  return network.isIpInList(addr, GESPERRT);
}

/** lookup-Ersatz fuer http(s).request: loest auf und lehnt gesperrte Ziele ab. */
function sichererLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, adressen) => {
    if (err) return callback(err);
    const liste = Array.isArray(adressen) ? adressen : [{ address: adressen, family: options.family || 4 }];
    const erlaubt = liste.filter((a) => !istGesperrt(a.address));
    if (!erlaubt.length) {
      const e = new Error('Dieses Ziel ist fuer die Icon-Suche gesperrt.');
      e.code = 'ZIEL_GESPERRT';
      return callback(e);
    }
    if (options.all) return callback(null, erlaubt);
    return callback(null, erlaubt[0].address, erlaubt[0].family);
  });
}

module.exports = { istGesperrt, sichererLookup };
