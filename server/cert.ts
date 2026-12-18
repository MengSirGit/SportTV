import forge from 'node-forge'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { X509Certificate, randomBytes } from 'node:crypto'

export function certificate(ips: string[]) {
  const dir = '.certs/'
  mkdirSync(dir, { recursive: true })
  const read = (f: string) => readFileSync(dir + f, 'utf8')
  try {
    const cert = read('server.pem'),
      key = read('server.key'),
      leaf = new X509Certificate(cert)
    if (
      Date.parse(leaf.validTo) > Date.now() + 86400000 &&
      ips.every((ip) => leaf.checkIP(ip)) &&
      leaf.verify(new X509Certificate(read('SportTV.crt')).publicKey)
    )
      return { key, cert }
  } catch {
    /* First launch or incomplete certificate. */
  }
  const p = forge.pki
  function create(label: string) {
    const keys = p.rsa.generateKeyPair(2048),
      c = p.createCertificate()
    c.publicKey = keys.publicKey
    c.serialNumber = '01' + randomBytes(15).toString('hex')
    c.validity.notBefore = new Date(Date.now() - 300000)
    c.validity.notAfter = new Date(Date.now() + 90 * 86400000)
    c.setSubject([{ name: 'commonName', value: label }])
    return { c, keys }
  }
  // The root signing key is never saved.
  const ca = create('SportTV local ' + randomBytes(4).toString('hex')),
    leaf = create('SportTV')
  ca.c.setIssuer(ca.c.subject.attributes)
  ca.c.setExtensions([
    {
      name: 'basicConstraints',
      cA: true,
      critical: true,
      pathLenConstraint: 0,
    },
    { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true },
    { name: 'subjectKeyIdentifier' },
  ])
  ca.c.sign(ca.keys.privateKey, forge.md.sha256.create())
  leaf.c.setIssuer(ca.c.subject.attributes)
  leaf.c.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
    { name: 'extKeyUsage', serverAuth: true },
    {
      name: 'subjectAltName',
      altNames: [
        { type: 2, value: 'localhost' },
        ...ips.map((ip) => ({ type: 7, ip })),
      ],
    },
  ])
  leaf.c.sign(ca.keys.privateKey, forge.md.sha256.create())
  const key = p.privateKeyToPem(leaf.keys.privateKey),
    cert = p.certificateToPem(leaf.c)
  writeFileSync(dir + 'server.key', key, { mode: 0o600 })
  writeFileSync(dir + 'server.pem', cert)
  writeFileSync(dir + 'SportTV.crt', p.certificateToPem(ca.c))
  console.log('已生成新的 .certs/SportTV.crt，Wi-Fi 测试前请核对并安装公钥证书')
  return { key, cert }
}
