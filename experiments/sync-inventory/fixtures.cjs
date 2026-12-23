// Deterministic synthetic trees, with no user data. Counts include folders.
function fixture(kind, n) {
  const folder = (title, children) => ({kind:"folder", title, children});
  const unicode = ["café", "東京", "💖", "a/b", 'a"b', "e\u0301"];
  const leaf = (title,url) => ({kind:"bookmark",title,url});
  function make(remote) {
    if (kind === "duplicates") {
      return folder("",Array.from({length:10},(_,j)=>folder("folder/"+j,
        Array.from({length:Math.floor(n*(remote ? .95 : 1)/10)},(_,i)=>{
          const id=i+j*123+(remote?7:0);
          return leaf("title "+id%31,"https://test.invalid/"+id%127);
        }))));
    }
    if (kind === "unique") {
      return folder("",Array.from({length:20},(_,j)=>folder("category/"+j,
        Array.from({length:Math.floor(n/20)},(_,i)=>{
          const id=j*Math.floor(n/20)+i;
          const value=remote&&id%7===0?id+n:id;
          return leaf(unicode[value%6]+" "+value,"https://test.invalid/path?q="+value);
        }))));
    }
    if (kind === "nested") {
      const groups=25;
      return folder("",Array.from({length:groups},(_,j)=>{
        const children=Array.from({length:Math.floor(n/groups)},(_,i)=>{
          const id=j*Math.floor(n/groups)+i;
          const value=remote&&id%11===0?id+n:id;
          return leaf(unicode[value%6]+" "+(value%201),"https://test.invalid/"+value%791);
        });
        let branch=folder("leaf / "+j,children);
        for(let k=0;k<12;k++) {
          const name=unicode[(k+j)%6]+" "+k+(remote&&j%9===0&&k===5?" renamed":"");
          branch=folder(name,[branch,folder("empty "+k,[])]);
        }
        return branch;
      }));
    }
    throw Error("Unknown fixture");
  }
  return [make(false),make(true)];
}
module.exports={fixture};
