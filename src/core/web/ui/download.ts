// Downloading in the browser without a raw anchor in a feature (spec privacy OV-3; shared by ExportCsvButton and
// DownloadJsonButton). The anchor is only created programmatically and removed right away; release the URL after the
// click.
export function downloadBlob(content: string, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    document.body.append(anchor);
    try {
      anchor.click();
    } finally {
      anchor.remove();
    }
  } finally {
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 0);
  }
}
