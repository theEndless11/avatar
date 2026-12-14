import * as T from './vendor/three.module.js';

// Cross sections in the combined rig's bind space, in millimetres.
// Roll from the inside of the neck out over the neckline of the training top.
export function makeCollar(top,style,palette){
  if(!top.skeleton||!style)return null;
  const indices=['Neck','Chest','Clavicle_l','Clavicle_r'].map(name=>
    top.skeleton.bones.findIndex(b=>b.name===name));
  if(indices.includes(-1))return null;
  const [coat,,shirt,accent]=palette.map(c=>new T.Color(c));
  const formal=style<=3,bow=style===3,polo=style===4;
  const fabric=formal?shirt:polo||style===5?accent:coat;
  const positions=[],colors=[],joints=[],weights=[],faces=[];
  const ease=T.MathUtils.smoothstep;
  function vertex([x,y,z],color,gain){
    positions.push(x*.001,y*.001,z*.001);
    colors.push(color.r*gain,color.g*gain,color.b*gain);
    // Near the top edge the neck dominates. Transfer load to the shirt
    // gradually and keep the two sides continuous across the placket.
    const neck=.05+.91*ease(y,1442,1495);
    const clavicle=(1-neck)*(.58+.28*ease(Math.abs(x),20,95));
    const left=clavicle*ease(x,-38,38);
    joints.push(...indices);
    weights.push(neck,1-neck-clavicle,left,clavicle-left);
  }
  function patch(cols,rows,sample){
    const first=positions.length/3;
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      sample(i/cols,j/rows);
      if(i&&j){
        const b=first+j*(cols+1)+i,a=b-cols-1;
        faces.push(a-1,a,b,b,a-1+cols+1,a-1);
      }
    }
  }
  const roll=[
    [58,45,34,-14,.49],[78,61,33,-2,.83],[86,67,32,0,1.06],
    [91,69,31,-5,.98],[107,77,22,-27,.91],[117,83,12,-44,.86]
  ];
  function band(angle,row){
    const [rx,rz,cz,offset]=roll[row],c=Math.cos(angle);
    const rise=formal||polo?1:style===5?.87:.71;
    const front=Math.max(0,c)**3;
    const y=1471+rise*(35-29*front)+offset*(formal||polo?1:.71);
    const rear=1-ease(c,-.5,.45);
    return [(rx+rear*(row>=2?5:0))*Math.sin(angle),y,cz+(rz+rear*(row>=2?7:0))*c];
  }
  patch(80,5,(u,v)=>{
    const a=(u-.5)*Math.PI*2,row=Math.round(v*5);
    vertex(band(a,row),formal&&row>2&&Math.abs(a)>.77?coat:fabric,roll[row][4]);
  });

  if(formal||polo){
    for(const side of [-1,1]){
      // Each leaf folds down from the curved roll to a point on the chest.
      function leaf(u,v){
        const [x,y,z]=band(.13+u*1.16,2);
        const tip=bow?39:style===2?55:48;
        const endY=bow?1418:1407;
        const arch=Math.sin(Math.PI*v);
        const px=T.MathUtils.lerp(x,tip+u*2,v);
        const py=T.MathUtils.lerp(y,endY+u*2,v);
        const pz=T.MathUtils.lerp(z+1,110,v)+arch*(10+14*u)+3*Math.sin(Math.PI*u);
        return [side*px,py,pz];
      }
      patch(24,14,(u,v)=>vertex(leaf(u,v),fabric,(.93+.12*Math.sin(Math.PI*u))*(u===0||u===1?.79:1)));
      // Turn both free edges back into the shirt, including the gusset
      // behind the knot. Keep the outside edge of the fold crisp.
      for(const u of [0,1])patch(3,14,(t,v)=>{
        const q=leaf(u,v);
        q[2]-=t*(12+12*v);
        q[0]+=side*t*(u?6:-10)*(1-v);
        q[1]-=t*4;
        vertex(q,fabric,.77-.28*t);
      });
    }
  }
  if(formal){
    if(bow){
      for(const side of [-1,1])patch(12,10,(u,v)=>{
        vertex([side*(4+u*39),1454+(v-.5)*(17+u*26),122+6*Math.sin(v*Math.PI)+3*Math.cos(u*Math.PI)],
          accent,1.12+.46*Math.cos(v*12));
      });
    }
    const knot=bow?[[1467,.1,123,.1],[1466,8,123,5],[1464,10,124,10],[1443,10,124,10],[1441,8,122,5],[1440,.1,122,.1]]:
      [[1477,.1,101,.1],[1476,13,102,6],[1471,19,105,11],[1461,18,107,13],[1434,11,108,10],[1427,9,103,8],[1425,.1,100,.1]];
    patch(28,knot.length-1,(u,v)=>{
      const [y,w,z,d]=knot[Math.round(v*(knot.length-1))],a=u*Math.PI*2;
      vertex([w*Math.sin(a),y,z+d*Math.cos(a)],accent,.82+.25*Math.sin(v*Math.PI));
    });
  }
  const g=new T.BufferGeometry();
  for(const [name,data,size] of [['position',positions,3],['color',colors,3],['skinWeight',weights,4]])
    g.setAttribute(name,new T.Float32BufferAttribute(data,size));
  g.setAttribute('skinIndex',new T.Uint16BufferAttribute(joints,4));
  g.setIndex(faces);g.computeVertexNormals();
  const mesh=new T.SkinnedMesh(g,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.74}));
  mesh.name='Folded collar';mesh.frustumCulled=false;
  mesh.bind(top.skeleton,top.bindMatrix);
  return mesh;
}
