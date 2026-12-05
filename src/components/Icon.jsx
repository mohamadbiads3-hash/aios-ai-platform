import {
  Activity, AlertTriangle, ArrowLeft, ArrowRight, Award, BarChart3, Book, BookOpen, Boxes,
  Braces, Briefcase, Bug, Calculator, Calendar, Check, CheckCheck, ChevronDown, ChevronLeft,
  ChevronRight, Circle, ClipboardCheck, ClipboardList, Clock, Code2, Compass, Copy, Cpu,
  CreditCard, Database, DollarSign, Download, Eye, FileCode2, FileText, Files, Film, FlaskConical,
  FolderOpen, Frame, Gauge, GitBranch, GraduationCap, Heart, Image, Images, Info, Key, Layers,
  Layout, LayoutTemplate, Lightbulb, Loader2, Lock, Mail, Megaphone, MessageSquare, Mic, MicOff,
  Microscope, Monitor, MoreVertical, Newspaper, PanelLeftClose, PanelLeftOpen, Palette, PenTool,
  PieChart, Play, Plus, Power, Presentation, Puzzle, Receipt, RefreshCw, Repeat, Rocket, ScanSearch,
  Search, Send, Server, Settings, Shapes, ShieldCheck, Smartphone, Sparkles, Square, StopCircle,
  Target, Terminal, TestTube2, TrendingUp, Trash2, Type, UserCheck, Users, Volume2, VolumeX,
  Wand2, Workflow, Wrench, X, Zap, Cloud, HardDrive, Save, Pencil, Sliders, Flame,
  ExternalLink, Expand, Minimize2, CircleDot, Brain, Bot, Paperclip,
} from 'lucide-react'
import {
  ListChecks, Languages, Scale, Handshake, Globe, Globe2, BrainCircuit, ShieldAlert, History,
  ListTree, FileArchive, UploadCloud, CloudSun, Pin, ThumbsDown, ThumbsUp, Link2, Flag,
  Stethoscope, CheckCircle2,
  LayoutDashboard, FolderTree, Plug, Command, FilePlus2, WifiOff, Moon, Inbox, Radar, Radio,
  ArrowRightLeft, Accessibility, Truck, Wallet, Tags, Blocks, Crown, Filter, RotateCcw,
  Bookmark, FolderPlus, ArrowUpRight, CircleHelp, GitCompare, CalendarRange, CalendarCheck,
  PencilRuler, Headphones, Siren, FileSignature, TriangleAlert, Maximize, Minimize,
} from 'lucide-react'

const EXTRA = {
  ListChecks, Languages, Scale, Handshake, Globe, Globe2, BrainCircuit, ShieldAlert, History,
  ListTree, FileArchive, UploadCloud, CloudSun, Pin, ThumbsDown, ThumbsUp, Link2, Flag,
  Stethoscope, CheckCircle2,
  LayoutDashboard, FolderTree, Plug, Command, FilePlus2, WifiOff, Moon, Inbox, Radar, Radio,
  ArrowRightLeft, Accessibility, Truck, Wallet, Tags, Blocks, Crown, Filter, RotateCcw,
  Bookmark, FolderPlus, ArrowUpRight, CircleHelp, GitCompare, CalendarRange, CalendarCheck,
  PencilRuler, Headphones, Siren, FileSignature, TriangleAlert, Maximize, Minimize,
}

const MAP = {
  Activity, AlertTriangle, ArrowLeft, ArrowRight, Award, BarChart3, Book, BookOpen, Boxes,
  Braces, Briefcase, Bug, Calculator, Calendar, Check, CheckCheck, ChevronDown, ChevronLeft,
  ChevronRight, Circle, ClipboardCheck, ClipboardList, Clock, Code2, Compass, Copy, Cpu,
  CreditCard, Database, DollarSign, Download, Eye, FileCode2, FileText, Files, Film, FlaskConical,
  FolderOpen, Frame, Gauge, GitBranch, GraduationCap, Heart, Image, Images, Info, Key, Layers,
  Layout, LayoutTemplate, Lightbulb, Loader2, Lock, Mail, Megaphone, MessageSquare, Mic, MicOff,
  Microscope, Monitor, MoreVertical, Newspaper, PanelLeftClose, PanelLeftOpen, Palette, PenTool,
  PieChart, Play, Plus, Power, Presentation, Puzzle, Receipt, RefreshCw, Repeat, Rocket, ScanSearch,
  Search, Send, Server, Settings, Shapes, ShieldCheck, Smartphone, Sparkles, Square, StopCircle,
  Target, Terminal, TestTube2, TrendingUp, Trash2, Type, UserCheck, Users, Volume2, VolumeX,
  Wand2, Workflow, Wrench, X, Zap, Cloud, HardDrive, Save, Pencil, Sliders, ExternalLink, Expand,
  Minimize2, CircleDot, Brain, Bot, Paperclip, Flame,
}

export default function Icon({ name, size = 18, className = '', strokeWidth = 1.9, ...rest }) {
  const Cmp = MAP[name] || EXTRA[name] || Sparkles
  return <Cmp size={size} className={className} strokeWidth={strokeWidth} {...rest} />
}
