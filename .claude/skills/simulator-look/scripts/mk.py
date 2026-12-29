"""Writes the YAML of a part's module from sizes in the frame of a photo: x to the right, y up, from the board's centre."""
import os
D=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../../openblocks/packages/makerblocks-simulator/modules/')
BLUE,BLACK,RED,PURPLE,GREEN='#154a85','#15171b','#9c211c','#3d1a5c','#1c5c38'
METAL,DARK,WHITE,GOLD='#b0b3b7','#17181b','#eef1f5','#b08d45'
def n(v):
    v=round(v,2); return str(int(v)) if v==int(v) else str(v)
def v(*a): return '['+', '.join(n(x) for x in a)+']'
def q(s): return "'"+str(s).replace("'","''")+"'"
class Part:
    """`T` is the upper side of the board: what is put down without `z` stands there."""
    def __init__(s,id,about,w,d,color=BLUE,corner=0.5,holes=(),t=1.6,z=0,look=False):
        s.id,s.about,s.w,s.d,s.look=id,about,w,d,look
        s.parts,s.shape,s.spots,s.T,s.top=[],[],[],t+z,t+z; s.lines=''; s.behaviour=''; s.down=0
        if color:
            h=f", holes: [{', '.join(v(x,-y,*r) for x,y,*r in holes)}]" if holes else ''
            s.parts.append(f"plate: {v(w,t,d)}, at: {v(0,z+t/2,0)}, corner: {n(corner)}, color: '{color}', finish: satin{h}")
            s.shape.append(f"box: {v(w,t,d)}, at: {v(0,z+t/2,0)}, color: '{color}'")
    def _put(s,what,x,y,h,color,z,axis=None,yaw=0,finish=None,round=0,count=1,step=None,extra=''):
        z=s.T if z is None else z
        t=f"{what}, at: {v(x,z+h/2,-y)}"
        if axis: t+=f", axis: {v(axis[0],axis[1],axis[2])}"
        if yaw: t+=f", yaw: {n(yaw)}"
        if round: t+=f", round: {n(round)}"
        if color: t+=f", color: '{color}'"
        if finish: t+=f", finish: {finish}"
        if count>1: t+=f", count: {count}, step: {v(step[0],step[2] if len(step)>2 else 0,-step[1])}"
        s.parts.append(t+extra); s.top=max(s.top,z+h)
    def box(s,x,y,w,d,h,color,z=None,solid=None,**k):
        s._put(f"box: {v(w,h,d)}",x,y,h,color,z,**k)
        if solid if solid is not None else (h>=3 and w*d>=25 and k.get('count',1)==1):
            s.shape.append(f"box: {v(w,h,d)}, at: {v(x,(s.T if z is None else z)+h/2,-y)}, color: '{color}'")
        return s
    def cyl(s,x,y,dia,h,color,z=None,solid=False,**k):
        s._put(f"cylinder: {v(dia,h)}",x,y,h,color,z,**k)
        if solid: s.shape.append(f"cylinder: {v(dia,h)}, at: {v(x,(s.T if z is None else z)+h/2,-y)}, color: '{color}'")
        return s
    def rod(s,x,y,dia,l,color,z,to=(1,0),solid=False,**k):
        """A cylinder that lies: z is the height of its middle, `to` its direction in the photo."""
        s._put(f"cylinder: {v(dia,l)}",x,y,0,color,z,axis=(to[0],0,-to[1]),**k); s.top=max(s.top,z+dia/2)
        if solid: s.shape.append(f"cylinder: {v(dia,l)}, at: {v(x,z,-y)}, axis: {v(to[0],0,-to[1])}, color: '{color}'")
        return s
    def ball(s,x,y,dia,color,z,**k):
        s._put(f"sphere: {n(dia)}",x,y,0,color,z,**k); s.top=max(s.top,z+dia/2); return s
    def use(s,look,x,y,yaw=0,z=None,**k):
        s._put(f"use: {look}",x,y,0,None,z,yaw=yaw,**k); return s
    def text(s,t,h,x,y,yaw=0,color='#e3e7ec',z=None,**k):
        rows=t if isinstance(t,list) else None
        if rows: k={**k}; step=k.pop('step'); k['extra']=f", step: {v(step[0],0,-step[1])}"
        s._put(f"print: {'['+', '.join(q(r) for r in rows)+']' if rows else q(t)}, height: {n(h)}",x,y,0.04,color,z,yaw=yaw,**k); return s
    def head(s,x,y,count,step,yaw=None,z=None):
        """A pin header; with `yaw` its pins are bent to that side."""
        s.use('pin-header' if yaw is None else 'pin-header-bent',x,y,yaw or 0,z=z,count=count,step=step); s.top=max(s.top,s.T+(8.5 if yaw is None else 2.5)); return s
    def raw(s,line): s.parts.append(line); return s
    def spot(s,line): s.spots.append(line); return s
    def does(s,b,**k): s.behaviour=b; return s
    def write(s,h=None,extra=''):
        if s.look:
            out=f"# {s.about}\nlook: 1\nparts:\n"+''.join(f"  - {{ {p} }}\n" for p in s.parts); f=D+'looks/'+s.id+'.yaml'
        else:
            out=f"# {s.about}\nmodule: 1\nsize: {v(s.w,h or s.top,s.d)}\nshape:\n"+''.join(f"  - {{ {p} }}\n" for p in s.shape)
            out+="look:\n"+''.join(f"  - {{ {p} }}\n" for p in s.parts)
            sp=list(s.spots)
            if not any(x.startswith('bottom:') for x in sp): sp.insert(0,"bottom: { kind: anchor, at: [0, 0, 0], axis: [0, -1, 0] }")
            out+="spots:\n"+''.join(f"  {x}\n" for x in sp)+extra
            if s.behaviour: out+=f"behaviour: {s.behaviour}\n"
            f=D+s.id+'.yaml'
        open(f,'w').write(out); return s
def look(id,about): return Part(id,about,0,0,None,t=0,look=True)
