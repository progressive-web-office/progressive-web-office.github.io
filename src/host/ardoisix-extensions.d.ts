export interface BrowserExtensionHost {
  list(): Promise<{noteId:string;path:string}[]>;
  listIndexable(): Promise<string[]>;
}
export function mountBrowserExtensions(options:{
  host:BrowserExtensionHost;
  shell:{open(path:string):Promise<unknown>};
  container:HTMLElement | null;
  loadDefinition?:()=>Promise<{parsePluginDefinition(text:string):{needle:string}}>;
}):{open():void;dispose():void};
