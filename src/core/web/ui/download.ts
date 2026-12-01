// Downloaden in de browser zonder rauw anker in een feature (spec privacy OV-3; gedeeld door ExportCsvButton en
// DownloadJsonButton). Het anker wordt alleen programmatisch gemaakt en direct weer verwijderd; de URL vrijgeven na deze klik.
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
