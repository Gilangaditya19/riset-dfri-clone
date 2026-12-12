export function isReceiptDownloaded(receiptData, downloadedData) {
  return receiptData != null
    && receiptData === downloadedData?.receiptData;
}
