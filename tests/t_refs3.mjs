import { parseReference, parseTrusted } from '../src/refs.js';
const C = [
 // conference
 ['[16] C. W. Lee, “Thermal stresses due to uniform heat flow in thick plates with a circular hole,” in Trans. 2nd Int. Conf. Structural Mechanics in Reactor Technology (SMiRT-2), Division L, Berlin, Germany, 1973.', 'paper-conference'],
 ['[5] K. Rao and P. Shetty, “Wear of coated tools,” in Proc. ASME Int. Mech. Eng. Congr. Expo., Phoenix, AZ, USA, 2019, pp. 112–118.', 'paper-conference'],
 ['Smith, A., Jones, B., 2018. Laser cladding of Inconel 718. In: Proceedings of the 10th International Conference on Surface Engineering, Shanghai, pp. 45–52.', 'paper-conference'],
 // chapter
 ['[21] J. R. Shewchuk, “Triangle: Engineering a 2D quality mesh generator and Delaunay triangulator,” in Applied Computational Geometry: Towards Geometric Engineering (Lecture Notes in Computer Science, vol. 1148), M. C. Lin and D. Manocha, Eds. Berlin, Germany: Springer, 1996, pp. 203–222.', 'chapter'],
 ['Kumar, R., 2020. Heat treatment of steels, in: Totten, G.E. (Ed.), Steel Heat Treatment Handbook. CRC Press, Boca Raton, pp. 101–150.', 'chapter'],
 // thesis
 ['[9] V. N. Ullal, “Inverse heat conduction analysis of quenching,” Ph.D. dissertation, Dept. Mech. Eng., NITK, Surathkal, India, 2018.', 'thesis'],
 ['Patel, D., 2015. Nanofluid boiling heat transfer. PhD thesis, Indian Institute of Science, Bangalore.', 'thesis'],
 // standard
 ['[12] Standard Test Method for Wear Testing with a Pin-on-Disk Apparatus, ASTM G99-17, ASTM International, West Conshohocken, PA, USA, 2017.', 'standard'],
 ['ASTM International, 2017. ASTM G99-17: Standard Test Method for Wear Testing with a Pin-on-Disk Apparatus. West Conshohocken, PA.', 'standard'],
 ['[3] ISO 6892-1:2019, Metallic materials — Tensile testing — Part 1: Method of test at room temperature, International Organization for Standardization, Geneva, 2019.', 'standard'],
];
let bad = 0;
for (const [r, type] of C) { const p = parseReference(r).csl; const ok = p.type === type; if (!ok) bad++; console.log(ok ? 'ok ' : 'BAD', parseTrusted(p) ? 'TRUST' : 'KEEP ', JSON.stringify(p)); }
process.exit(bad ? 1 : 0);
