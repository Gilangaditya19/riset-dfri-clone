export const sampleInvoices = [
  {
    id: 'tokopedia-brin-cfc',
    platform: 'Tokopedia',
    pembelianKe: '1',
    name: 'Invoice Tokopedia BRIN - Fibocom & Foxconn Modul Dell (2 Barang)',
    filename: 'Invoice_Tokopedia_586000000000000001.pdf',
    invoiceNumber: '586000000000000001',
    transactionDate: '27/10/2026',
    transactionDateText: '27 Oktober 2026',
    sellerName: 'Toko Elektronik Demo',
    buyerName: 'Unit Riset Demo',
    subtotalProducts: 2260000,
    otherFees: 54878,
    totalAmount: 2314878,

    noBukti: '2.12/PRTP-ORPA/SBKU/KWT/2026',
    tahunAnggaran: '2026',
    mataAnggaran: '521211',
    kodeOutput: '124.01.KB.6692.SDB',
    jenisPengeluaran: 'Belanja Barang Non Operasional Lainnya',
    terimaDari: 'Penanggung Jawab Anggaran SBK Risnov ORPA/Deputi Fasilitas Riset dan Inovasi - BRIN',
    namaKegiatan: 'Pembelian bahan kegiatan risnov  atas nama Peneliti Contoh Laboratorium Perangkat Elektronik CFC 2.12',
    judulPengadaanRekap: 'PENGADAAN BELANJA BAHAN',
    subJudulPengadaanRekap: 'Perancangan  - Tahap 2  a.n. Peneliti Contoh',
    keteranganBarangRekap: 'Peneliti Contoh Laboratorium Perangkat Elektronik CFC 2.12',
    kotaKwitansi: 'Tangerang Selatan',
    kotaRekap: 'Serpong',
    pejabatMenyetujui: 'Penyetuju Demo',
    nipMenyetujui: '000000000000000001',
    pejabatMembayarkan: 'Bendahara Demo',
    nipMembayarkan: '000000000000000002',
    pejabatMenerima: 'Terlampir',

    items: [
      {
        id: 'item-1',
        name: 'Fibocom L850-GL | 450Mbps LTE Module Cat9 | Modem Rakitan',
        fullName: 'Fibocom L850-GL | 450Mbps LTE Module Cat9 | Modem Rakitan',
        qty: 2,
        unit: 'Pcs',
        basePrice: 270000,
        baseTotal: 540000,
        extraFee: 27439,
        unitPrice: 297439,
        total: 594878
      },
      {
        id: 'item-2',
        name: 'Foxconn Modul Dell dw5821e T77W968 1Gbps LTE Module Cat16 Modem Rakitan',
        fullName: 'Foxconn Modul Dell dw5821e T77W968 1Gbps LTE Module Cat16 Modem Rakitan',
        qty: 2,
        unit: 'Pcs',
        basePrice: 860000,
        baseTotal: 1720000,
        extraFee: 27439,
        unitPrice: 860000,
        total: 1720000
      }
    ],
    rawText: `
586000000000000001
Penjual : Toko Elektronik Demo Pembeli : Unit Riset Demo
Tanggal Pembelian : 27 Oktober 2026
Alamat Pengiriman : Unit Riset Demo
Alamat Contoh

INFO PRODUK JUMLAH HARGA SATUAN TOTAL HARGA
ORDER RECEIPT
Fibocom L850-GL | 450Mbps LTE Module Cat9 | Modem Rakitan
Berat: 200 gr Proteksi Produk
2 Rp270.000 Rp540.000

Foxconn Modul Dell dw5821e T77W968 1Gbps LTE Module Cat16 Modem Rakitan dengan Qualcomm Snapdragon X20 LTE Modem dan Driver T77W968 F1 0 0 4 2 GC 010 - Device
Berat: 500 gr
2 Rp860.000 Rp1.720.000

Tambahan
Proteksi Produk 2 Rp28.404
SUBTOTAL HARGA PRODUK Rp2.260.000
Total ongkos kirim Rp23.000
Diskon ongkos kirim dari penjual -Rp10.000
Total proteksi produk Rp28.404
Asuransi pengiriman Rp13.400
Biaya jasa aplikasi Rp74
TOTAL BELANJA Rp2.314.878
Metode Pembayaran: BRI Virtual Account
Struk ini berfungsi sebagai Bukti Pemesanan dan/atau Pembelian
    `.trim()
  },
  {
    id: 'tokopedia-single-item',
    platform: 'Tokopedia',
    pembelianKe: '2',
    name: 'Invoice Tokopedia - Modul Riset Sensor IoT (1 Barang)',
    filename: 'Invoice_Tokopedia_INV-20240915-MPL-7000000003.pdf',
    invoiceNumber: 'INV/20240915/MPL/7000000003',
    transactionDate: '15/09/2024',
    transactionDateText: '15 September 2024',
    sellerName: 'Toko Robotika Demo',
    buyerName: 'Unit Riset Demo',
    subtotalProducts: 360000,
    otherFees: 25000,
    totalAmount: 385000,

    noBukti: '1.05/PRTP-ORPA/SBKU/KWT/2024',
    tahunAnggaran: '2024',
    mataAnggaran: '521211',
    kodeOutput: '124.01.KB.6692.SDB',
    jenisPengeluaran: 'Belanja Barang Non Operasional Lainnya',
    terimaDari: 'Penanggung Jawab Anggaran SBK Risnov ORPA/Deputi Fasilitas Riset dan Inovasi - BRIN',
    namaKegiatan: 'Pembelian modul riset sensor mikrokontroler BRIN',
    judulPengadaanRekap: 'PENGADAAN BELANJA BAHAN',
    subJudulPengadaanRekap: 'Pengujian Telemetri Sensor a.n. Peneliti BRIN',
    keteranganBarangRekap: 'Pengujian Telemetri CFC 1.05',
    kotaKwitansi: 'Tangerang Selatan',
    kotaRekap: 'Serpong',
    pejabatMenyetujui: 'Penyetuju Demo',
    nipMenyetujui: '000000000000000001',
    pejabatMembayarkan: 'Bendahara Demo',
    nipMembayarkan: '000000000000000002',
    pejabatMenerima: 'Terlampir',

    items: [
      {
        id: 'item-1',
        name: 'ESP32-WROOM-32D Development Board',
        fullName: 'ESP32-WROOM-32D Development Board WiFi BLE',
        qty: 3,
        unit: 'Pcs',
        basePrice: 120000,
        baseTotal: 360000,
        extraFee: 25000,
        unitPrice: 128333,
        total: 385000
      }
    ],
    rawText: `
INVOICE
Diterbitkan atas nama:
Penjual: Toko Robotika Demo
Nomor: INV/20240915/MPL/7000000003
Tanggal: 15 September 2024

Tujuan Pengiriman:
Penerima: Unit Riset Demo
Alamat: Pusat Teknologi Penerbangan BRIN

Info Produk
3x ESP32-WROOM-32D Development Board WiFi BLE Rp 120.000 Rp 360.000

Rincian Pembayaran
Subtotal Produk: Rp 360.000
Biaya Pengiriman: Rp 25.000
Total Pembayaran: Rp 385.000
    `.trim()
  },
  {
    id: 'tokopedia-multi-items',
    platform: 'Tokopedia',
    pembelianKe: '3',
    name: 'Invoice Tokopedia (4 Barang - Riset Elektronika & Antena)',
    filename: 'Invoice_Tokopedia_586000000000000002.pdf',
    invoiceNumber: '586000000000000002',
    transactionDate: '27/10/2026',
    transactionDateText: '27 Oktober 2026',
    sellerName: 'Toko Elektronik Demo',
    buyerName: 'Unit Riset Demo',
    subtotalProducts: 2500000,
    otherFees: 25000,
    totalAmount: 2525000,

    noBukti: '2.12/PRTP-ORPA/SBKU/KWT/2026',
    tahunAnggaran: '2026',
    mataAnggaran: '521211',
    kodeOutput: '124.01.KB.6692.SDB',
    jenisPengeluaran: 'Belanja Barang Non Operasional Lainnya',
    terimaDari: 'Penanggung Jawab Anggaran SBK Risnov ORPA/Deputi Fasilitas Riset dan Inovasi - BRIN',
    namaKegiatan: 'Pembelian bahan kegiatan risnov atas nama Peneliti Contoh Laboratorium Perangkat Elektronik CFC 2.12',
    judulPengadaanRekap: 'PENGADAAN BELANJA BAHAN',
    subJudulPengadaanRekap: 'Perancangan - Tahap 2 a.n. Peneliti Contoh',
    keteranganBarangRekap: 'Peneliti Contoh Laboratorium Perangkat Elektronik CFC 2.12',
    kotaKwitansi: 'Tangerang Selatan',
    kotaRekap: 'Serpong',
    pejabatMenyetujui: 'Penyetuju Demo',
    nipMenyetujui: '000000000000000001',
    pejabatMembayarkan: 'Bendahara Demo',
    nipMembayarkan: '000000000000000002',
    pejabatMenerima: 'Terlampir',

    items: [
      {
        id: 'item-1',
        name: 'Fibocom L850-GL | 450Mbps LTE Module Cat9 | Modem Rakitan',
        fullName: 'Fibocom L850-GL | 450Mbps LTE Module Cat9 | Modem Rakitan',
        qty: 2,
        unit: 'Pcs',
        basePrice: 270000,
        baseTotal: 540000,
        extraFee: 6250,
        unitPrice: 273125,
        total: 546250
      },
      {
        id: 'item-2',
        name: 'Foxconn Modul Dell dw5821e T77W968 1Gbps LTE Module Cat16 Modem Rakitan',
        fullName: 'Foxconn Modul Dell dw5821e T77W968 1Gbps LTE Module Cat16 Modem Rakitan',
        qty: 2,
        unit: 'Pcs',
        basePrice: 860000,
        baseTotal: 1720000,
        extraFee: 6250,
        unitPrice: 863125,
        total: 1726250
      },
      {
        id: 'item-3',
        name: 'Antena Modem Eksternal High Gain 4G LTE SMA Male',
        fullName: 'Antena Modem Eksternal High Gain 4G LTE SMA Male',
        qty: 4,
        unit: 'Pcs',
        basePrice: 45000,
        baseTotal: 180000,
        extraFee: 6250,
        unitPrice: 46563,
        total: 186250
      },
      {
        id: 'item-4',
        name: 'Kabel Pigtail SMA Female to IPEX U.FL RG178',
        fullName: 'Kabel Pigtail SMA Female to IPEX U.FL RG178',
        qty: 4,
        unit: 'Pcs',
        basePrice: 15000,
        baseTotal: 60000,
        extraFee: 6250,
        unitPrice: 16563,
        total: 66250
      }
    ],
    rawText: `
586000000000000002
Penjual : Toko Elektronik Demo Pembeli : Unit Riset Demo
Tanggal Pembelian : 27 Oktober 2026
Alamat Pengiriman : Unit Riset Demo
Alamat Contoh

INFO PRODUK JUMLAH HARGA SATUAN TOTAL HARGA
ORDER RECEIPT
Fibocom L850-GL | 450Mbps LTE Module Cat9 | Modem Rakitan
Berat: 200 gr
2 Rp270.000 Rp540.000

Foxconn Modul Dell dw5821e T77W968 1Gbps LTE Module Cat16 Modem Rakitan
Berat: 500 gr
2 Rp860.000 Rp1.720.000

Antena Modem Eksternal High Gain 4G LTE SMA Male
Berat: 150 gr
4 Rp45.000 Rp180.000

Kabel Pigtail SMA Female to IPEX U.FL RG178
Berat: 50 gr
4 Rp15.000 Rp60.000

Catatan Pesanan: Tolong packing kayu dan bubble wrap tebal
SUBTOTAL HARGA PRODUK Rp2.500.000
Total ongkos kirim Rp25.000
TOTAL BELANJA Rp2.525.000
Metode Pembayaran: BRI Virtual Account
Struk ini berfungsi sebagai Bukti Pemesanan dan/atau Pembelian
    `.trim()
  },
  {
    id: 'shopee-sample-invoice',
    platform: 'Shopee',
    pembelianKe: '4',
    name: 'Invoice Shopee - Modul Sensor & Komponen (3 Barang)',
    filename: 'Invoice_Shopee_241026DEMO123.pdf',
    invoiceNumber: '241026DEMO123',
    transactionDate: '26/10/2026',
    transactionDateText: '26 Oktober 2026',
    sellerName: 'Toko Komponen Demo',
    buyerName: 'Unit Riset Demo',
    subtotalProducts: 475000,
    otherFees: 15000,
    totalAmount: 490000,

    noBukti: '3.10/PRTP-ORPA/SBKU/KWT/2026',
    tahunAnggaran: '2026',
    mataAnggaran: '521211',
    kodeOutput: '124.01.KB.6692.SDB',
    jenisPengeluaran: 'Belanja Barang Non Operasional Lainnya',
    terimaDari: 'Penanggung Jawab Anggaran SBK Risnov ORPA/Deputi Fasilitas Riset dan Inovasi - BRIN',
    namaKegiatan: 'Pembelian modul sensor dan komponen riset pengujian BRIN',
    judulPengadaanRekap: 'PENGADAAN BELANJA BAHAN',
    subJudulPengadaanRekap: 'Pengujian Sensor Telemetri a.n. Peneliti BRIN',
    keteranganBarangRekap: 'Pengujian Telemetri ORPA BRIN',
    kotaKwitansi: 'Tangerang Selatan',
    kotaRekap: 'Serpong',
    pejabatMenyetujui: 'Penyetuju Demo',
    nipMenyetujui: '000000000000000001',
    pejabatMembayarkan: 'Bendahara Demo',
    nipMembayarkan: '000000000000000002',
    pejabatMenerima: 'Terlampir',

    items: [
      {
        id: 'item-1',
        name: 'Sensor Suhu Kelembaban BME280 I2C SPI High Precision',
        fullName: 'Sensor Suhu Kelembaban BME280 I2C SPI High Precision',
        qty: 5,
        unit: 'Pcs',
        basePrice: 55000,
        baseTotal: 275000,
        extraFee: 5000,
        unitPrice: 56000,
        total: 280000
      },
      {
        id: 'item-2',
        name: 'Modul Step Down DC-DC LM2596 Adjustable Voltage Regulator',
        fullName: 'Modul Step Down DC-DC LM2596 Adjustable Voltage Regulator',
        qty: 10,
        unit: 'Pcs',
        basePrice: 12000,
        baseTotal: 120000,
        extraFee: 5000,
        unitPrice: 12500,
        total: 125000
      },
      {
        id: 'item-3',
        name: 'Kabel Jumper Dupont 40 Pin 20cm Male to Female',
        fullName: 'Kabel Jumper Dupont 40 Pin 20cm Male to Female',
        qty: 8,
        unit: 'Pcs',
        basePrice: 10000,
        baseTotal: 80000,
        extraFee: 5000,
        unitPrice: 10625,
        total: 85000
      }
    ],
    rawText: `
SHOPEE
INVOICE PESANAN
No. Pesanan: 241026DEMO123
Waktu Pembayaran: 26-10-2026 14:32:00
Nama Toko: Toko Komponen Demo
Nama Pembeli: Unit Riset Demo
Alamat Pengiriman: Pusat Teknologi Penerbangan BRIN

DAFTAR PESANAN
5x Sensor Suhu Kelembaban BME280 I2C SPI High Precision Rp 55.000 Rp 275.000
10x Modul Step Down DC-DC LM2596 Adjustable Voltage Regulator Rp 12.000 Rp 120.000
8x Kabel Jumper Dupont 40 Pin 20cm Male to Female Rp 10.000 Rp 80.000

RINCIAN PEMBAYARAN
Subtotal Produk: Rp 475.000
Total Ongkos Kirim: Rp 15.000
Total Pembayaran: Rp 490.000
Metode Pembayaran: ShopeePay / Transfer Bank
    `.trim()
  },
  {
    id: 'multi-file-bundle-sample',
    isBundle: true,
    platform: 'Multi-File',
    pembelianKe: '1-2',
    name: 'Multi-File (2 Berkas Tokopedia: Fibocom + Sensor IoT - 3 Barang)',
    filename: 'Bundle_2_Invoice_Tokopedia.pdf',
    invoiceNumber: '586000000000000001, INV/20240915/MPL/7000000003',
    transactionDate: '27/10/2026',
    transactionDateText: '27 Oktober 2026',
    sellerName: 'Toko Elektronik Demo, Toko Robotika Demo',
    subtotalProducts: 2620000,
    otherFees: 79878,
    totalAmount: 2699878,
    items: [
      {
        id: 'item-1',
        name: 'Fibocom L850-GL | 450Mbps LTE Module Cat9 | Modem Rakitan',
        fullName: 'Fibocom L850-GL | 450Mbps LTE Module Cat9 | Modem Rakitan',
        qty: 2,
        unit: 'Pcs',
        basePrice: 270000,
        baseTotal: 540000,
        extraFee: 26626,
        unitPrice: 283313,
        total: 566626,
        sourceFile: 'Invoice_Tokopedia_586000000000000001.pdf'
      },
      {
        id: 'item-2',
        name: 'Foxconn Modul Dell dw5821e T77W968 1Gbps LTE Module Cat16 Modem Rakitan',
        fullName: 'Foxconn Modul Dell dw5821e T77W968 1Gbps LTE Module Cat16 Modem Rakitan',
        qty: 2,
        unit: 'Pcs',
        basePrice: 860000,
        baseTotal: 1720000,
        extraFee: 26626,
        unitPrice: 873313,
        total: 1746626,
        sourceFile: 'Invoice_Tokopedia_586000000000000001.pdf'
      },
      {
        id: 'item-3',
        name: 'ESP32-WROOM-32D Development Board WiFi BLE',
        fullName: 'ESP32-WROOM-32D Development Board WiFi BLE',
        qty: 3,
        unit: 'Pcs',
        basePrice: 120000,
        baseTotal: 360000,
        extraFee: 26626,
        unitPrice: 128875,
        total: 386626,
        sourceFile: 'Invoice_Tokopedia_INV-20240915-MPL-7000000003.pdf'
      }
    ],
    sourceFiles: [
      { name: 'Invoice_Tokopedia_586000000000000001.pdf', itemCount: 2, totalAmount: 2314878 },
      { name: 'Invoice_Tokopedia_INV-20240915-MPL-7000000003.pdf', itemCount: 1, totalAmount: 385000 }
    ],
    bundleList: [
      {
        filename: 'Invoice_Tokopedia_586000000000000001.pdf',
        pembelianKe: '1',
        rawText: `
586000000000000001
Penjual : Toko Elektronik Demo Pembeli : Unit Riset Demo
Tanggal Pembelian : 27 Oktober 2026
INFO PRODUK JUMLAH HARGA SATUAN TOTAL HARGA
ORDER RECEIPT
Fibocom L850-GL | 450Mbps LTE Module Cat9 | Modem Rakitan
2 Rp270.000 Rp540.000
Foxconn Modul Dell dw5821e T77W968 1Gbps LTE Module Cat16 Modem Rakitan
2 Rp860.000 Rp1.720.000
SUBTOTAL HARGA PRODUK Rp2.260.000
TOTAL BELANJA Rp2.314.878
        `.trim()
      },
      {
        filename: 'Invoice_Tokopedia_INV-20240915-MPL-7000000003.pdf',
        pembelianKe: '2',
        rawText: `
INVOICE
INV/20240915/MPL/7000000003
Penjual: Toko Robotika Demo
Tanggal Pembelian : 15 September 2024
DAFTAR PESANAN
ESP32-WROOM-32D Development Board WiFi BLE
3 Rp120.000 Rp360.000
SUBTOTAL HARGA PRODUK Rp360.000
TOTAL BELANJA Rp385.000
        `.trim()
      }
    ]
  }
];
