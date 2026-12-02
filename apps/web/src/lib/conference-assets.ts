export interface ConferenceAsset {
  id: string;
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  byteSize: number;
  width: number | null;
  height: number | null;
  pages: number | null;
  originalFilename: string;
  createdAt: string;
}
