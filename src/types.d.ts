declare module '*?raw' {
  const content: string
  export default content
}

interface Window {
  amadeus: import('./shared/api').AmadeusApi
}
