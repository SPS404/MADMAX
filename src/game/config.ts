export interface Track { name: string; r: number[]; y: number; k: number; wall: number; dune: number; grip: number; road: string; sand: number; fog: number; den: number; water?: 1; asphalt?: 1 }
export const TRACKS: Track[] = [
{name:'Desert Canyon',r:[230,250,190,240,260,180,220,270,200,240],y:4,k:3,wall:38,dune:4,grip:5,road:'#a7622f',sand:0xc57b3c,fog:0xd88a55,den:.0028},
{name:'Sunken Valley',r:[240,200,230,270,210,250,190,260],y:0,k:1,wall:28,dune:2,grip:4.5,road:'#80583a',sand:0xa8754a,fog:0xc99a78,den:.0025,water:1},
{name:'Wasteland Highway',r:[260,260,170,230,160,250,270,180,240,200,250,190],y:2,k:2,wall:14,dune:3,grip:8,road:'#3d3936',sand:0xb98550,fog:0xc4916a,den:.0022,asphalt:1},
{name:'Rocky Badlands',r:[260,170,250,150,270,200,280,160,240],y:9,k:7,wall:-30,dune:5,grip:5.5,road:'#8d4b2c',sand:0xa3522f,fog:0xb86f52,den:.0042}];
